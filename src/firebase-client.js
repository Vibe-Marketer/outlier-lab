import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ZERO_DRIVE_ELEMENT_TAGS,
  ZeroDriveExplorerController,
  ZeroDrivePopupBlockedError,
  buildHostedPickerUrl,
  handleZeroDriveStorageError,
  openHostedPicker,
  parseZeroDriveStorageError,
  registerZeroDriveElements,
} from '@7xsystems/zerodrive-widget';
import firebaseConfig from '../firebase-applet-config.json';

const HAS_CONFIG = Boolean(
  firebaseConfig &&
  typeof firebaseConfig === 'object' &&
  firebaseConfig.apiKey &&
  firebaseConfig.projectId
);

let app = null;
let dbInstance = null;
let authInstance = null;
let initError = null;

if (HAS_CONFIG) {
  try {
    app = initializeApp(firebaseConfig);
    dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    authInstance = getAuth(app);
  } catch (err) {
    initError = err instanceof Error ? err.message : String(err);
  }
}

export const db = dbInstance;
export const auth = authInstance;

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

export function handleFirestoreError(error, operationType, path) {
  const readable = error instanceof Error ? error.message : String(error || 'Firestore request failed');
  const errInfo = {
    error: readable,
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  const wrapped = new Error(readable);
  wrapped.details = errInfo;
  throw wrapped;
}

// ───────────────────────── Blueprint-Synchronized Sanitizers ─────────────────────────

const VALID_ROUTING_MODES = new Set(['bridge_first', 'bridge_only', 'cloud_first']);
const VALID_ASSET_TYPES = new Set(['script', 'breakdown', 'framework', 'memory', 'upload_ref', 'hook']);
const VALID_STORAGE_PROVIDERS = new Set(['firestore', 'cloudflare_r2', 'zerodrive', 'external_url']);

function sanitizeId(raw, maxLen = 80, fallback = 'default') {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeStr(raw, maxLen) {
  return String(raw == null ? '' : raw).trim().slice(0, maxLen);
}

// ───────────────────────── Reactive State & Startup Check ─────────────────────────

const state = {
  ready: !auth,
  configured: Boolean(HAS_CONFIG && db && auth),
  connected: false,
  projectId: firebaseConfig?.projectId || '',
  databaseId: firebaseConfig?.firestoreDatabaseId || '',
  user: null,
  workspaces: [],
  assets: [],
  activeWorkspaceId: 'aisimple',
  lastError: initError,
};

const listeners = new Set();
let unsubWorkspaces = null;
let unsubAssets = null;
let probePromise = null;

function notify() {
  const snapshot = getState();
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {}
  }
}

export function getState() {
  return {
    ...state,
    workspaces: [...state.workspaces],
    assets: [...state.assets],
  };
}

export function subscribe(fn) {
  listeners.add(fn);
  try {
    fn(getState());
  } catch {}
  return () => listeners.delete(fn);
}

export async function checkConnection() {
  if (!db) {
    state.connected = false;
    notify();
    return false;
  }
  if (state.connected) return true;
  if (probePromise) return probePromise;
  probePromise = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      state.connected = true;
      state.lastError = null;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error || '');
      if (/client is offline|network|failed to fetch|unavailable/i.test(msg)) {
        state.connected = false;
        state.lastError = 'Firestore is currently unreachable (offline).';
      } else {
        // Permission-denied on the probe path confirms live server reachability
        state.connected = true;
        state.lastError = null;
      }
    } finally {
      probePromise = null;
      notify();
    }
    return state.connected;
  })();
  return probePromise;
}

function clearSubscriptions() {
  if (unsubWorkspaces) {
    unsubWorkspaces();
    unsubWorkspaces = null;
  }
  if (unsubAssets) {
    unsubAssets();
    unsubAssets = null;
  }
  state.workspaces = [];
  state.assets = [];
}

async function ensureUserProfile(user) {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const existing = await getDoc(ref);
    const displayName = sanitizeStr(user.displayName || user.email || 'Outlier User', 120) || 'Outlier User';
    const email = sanitizeStr(user.email || '', 200);
    const photoUrl = sanitizeStr(user.photoURL || '', 500);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoUrl,
        routingMode: 'bridge_first',
        preferredEngine: 'auto',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName,
        photoUrl,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

function attachUserListeners(user) {
  clearSubscriptions();

  const wsPath = 'workspaces';
  const wsQuery = query(collection(db, wsPath), where('ownerId', '==', user.uid));
  unsubWorkspaces = onSnapshot(
    wsQuery,
    (snap) => {
      state.connected = true;
      state.workspaces = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      state.lastError = null;
      notify();
    },
    (error) => {
      state.lastError = error instanceof Error ? error.message : String(error || 'Firestore listener error');
      notify();
    }
  );

  attachAssetListener(user, state.activeWorkspaceId);
}

function attachAssetListener(user, workspaceId) {
  if (unsubAssets) {
    unsubAssets();
    unsubAssets = null;
  }
  if (!user) {
    state.assets = [];
    notify();
    return;
  }
  const safeWs = sanitizeId(workspaceId, 80, 'aisimple');
  state.activeWorkspaceId = safeWs;
  const assetsPath = `workspaces/${safeWs}/assets`;
  const assetsQuery = query(
    collection(db, 'workspaces', safeWs, 'assets'),
    where('ownerId', '==', user.uid),
    where('workspaceId', '==', safeWs)
  );
  unsubAssets = onSnapshot(
    assetsQuery,
    (snap) => {
      state.connected = true;
      state.assets = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      notify();
    },
    (error) => {
      state.lastError = error instanceof Error ? error.message : String(error || 'Firestore assets listener error');
      notify();
    }
  );
}

// ───────────────────────── Public Auth & CRUD Methods ─────────────────────────

export async function signInWithGoogle() {
  if (!auth) throw new Error('Firebase Auth is not configured in this build.');
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutUser() {
  clearSubscriptions();
  if (!auth) return;
  await signOut(auth);
}

export function setActiveWorkspace(workspaceId) {
  const safeWs = sanitizeId(workspaceId, 80, 'aisimple');
  state.activeWorkspaceId = safeWs;
  if (auth && auth.currentUser) {
    attachAssetListener(auth.currentUser, safeWs);
  } else {
    notify();
  }
}

export async function syncWorkspaceToCloud(payload = {}) {
  const user = auth?.currentUser;
  if (!user || !db) throw new Error('Sign in with Google to sync workspaces to Firebase.');
  const workspaceId = sanitizeId(payload.workspaceId || state.activeWorkspaceId, 80, 'aisimple');
  const wsPath = `workspaces/${workspaceId}`;
  const ref = doc(db, 'workspaces', workspaceId);

  const routingMode = VALID_ROUTING_MODES.has(payload.routingMode) ? payload.routingMode : 'bridge_first';
  const fallbackOrder = Array.isArray(payload.fallbackOrder)
    ? payload.fallbackOrder.map((x) => sanitizeStr(x, 60)).filter(Boolean).slice(0, 12)
    : [];
  const name = sanitizeStr(payload.name || workspaceId, 100) || workspaceId;
  const tagline = sanitizeStr(payload.tagline || '', 300);
  const niche = sanitizeStr(payload.niche || '', 200);
  const voiceSummary = sanitizeStr(payload.voiceSummary || '', 4000);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        workspaceId,
        ownerId: user.uid,
        name,
        tagline,
        niche,
        voiceSummary,
        routingMode,
        fallbackOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name,
        tagline,
        niche,
        voiceSummary,
        routingMode,
        fallbackOrder,
        updatedAt: serverTimestamp(),
      });
    }
    attachAssetListener(user, workspaceId);
    return { ok: true, workspaceId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wsPath);
  }
}

export async function saveAssetToCloud(workspaceId, payload = {}) {
  const user = auth?.currentUser;
  if (!user || !db) throw new Error('Sign in with Google to save assets to Firebase.');
  const safeWs = sanitizeId(workspaceId || state.activeWorkspaceId, 80, 'aisimple');

  // Ensure parent workspace exists for the Master Gate
  const wsRef = doc(db, 'workspaces', safeWs);
  try {
    const wsSnap = await getDoc(wsRef);
    if (!wsSnap.exists()) {
      await syncWorkspaceToCloud({ workspaceId: safeWs, name: safeWs });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `workspaces/${safeWs}`);
  }

  const assetId = sanitizeId(payload.assetId || `asset_${Date.now()}`, 128, `asset_${Date.now()}`);
  const assetPath = `workspaces/${safeWs}/assets/${assetId}`;
  const ref = doc(db, 'workspaces', safeWs, 'assets', assetId);

  const title = sanitizeStr(payload.title || 'Untitled Asset', 160) || 'Untitled Asset';
  const assetType = VALID_ASSET_TYPES.has(payload.assetType) ? payload.assetType : 'script';
  const storageProvider = VALID_STORAGE_PROVIDERS.has(payload.storageProvider)
    ? payload.storageProvider
    : 'firestore';
  const content = sanitizeStr(payload.content || '', 20000);
  const externalUrl = sanitizeStr(payload.externalUrl || '', 1000);
  const tags = Array.isArray(payload.tags)
    ? payload.tags.map((t) => sanitizeStr(t, 50)).filter(Boolean).slice(0, 10)
    : [];

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        assetId,
        workspaceId: safeWs,
        ownerId: user.uid,
        title,
        assetType,
        storageProvider,
        content,
        externalUrl,
        tags,
        status: 'draft',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title,
        assetType,
        storageProvider,
        content,
        externalUrl,
        tags,
        updatedAt: serverTimestamp(),
      });
    }
    return { ok: true, assetId, workspaceId: safeWs };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, assetPath);
  }
}

export async function archiveAssetInCloud(workspaceId, assetId) {
  const user = auth?.currentUser;
  if (!user || !db) throw new Error('Sign in with Google first.');
  const safeWs = sanitizeId(workspaceId || state.activeWorkspaceId, 80, 'aisimple');
  const safeAsset = sanitizeId(assetId, 128);
  const assetPath = `workspaces/${safeWs}/assets/${safeAsset}`;
  try {
    await updateDoc(doc(db, 'workspaces', safeWs, 'assets', safeAsset), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, assetPath);
  }
}

export async function deleteAssetFromCloud(workspaceId, assetId) {
  const user = auth?.currentUser;
  if (!user || !db) throw new Error('Sign in with Google first.');
  const safeWs = sanitizeId(workspaceId || state.activeWorkspaceId, 80, 'aisimple');
  const safeAsset = sanitizeId(assetId, 128);
  const assetPath = `workspaces/${safeWs}/assets/${safeAsset}`;
  try {
    await deleteDoc(doc(db, 'workspaces', safeWs, 'assets', safeAsset));
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, assetPath);
  }
}

// ───────────────────────── Boot Auth Listener ─────────────────────────

if (auth) {
  onAuthStateChanged(auth, async (user) => {
    state.ready = true;
    if (user) {
      state.user = {
        uid: user.uid,
        displayName: user.displayName || user.email || 'Account',
        email: user.email || '',
        emailVerified: Boolean(user.emailVerified),
        photoURL: user.photoURL || '',
      };
      notify();
      try {
        await ensureUserProfile(user);
        state.connected = true;
        attachUserListeners(user);
      } catch (err) {
        state.lastError = err instanceof Error ? err.message : String(err);
        notify();
      }
    } else {
      state.user = null;
      clearSubscriptions();
      notify();
    }
  });
}

// ───────────────────────── Official @7xsystems/zerodrive-widget Registration ─────────────────────────

try {
  registerZeroDriveElements();
} catch (_) {}

window.OL_ZERODRIVE_WIDGET = {
  package: '@7xsystems/zerodrive-widget',
  version: '0.2.1',
  defaultAppFolder: '_APPS/OutlierLab',
  tags: ZERO_DRIVE_ELEMENT_TAGS,
  ZeroDriveExplorerController,
  ZeroDrivePopupBlockedError,
  buildHostedPickerUrl,
  openHostedPicker,
  registerZeroDriveElements,
  parseZeroDriveStorageError,
  handleZeroDriveStorageError,
};

window.OL_FIREBASE = {
  getState,
  subscribe,
  checkConnection,
  signInWithGoogle,
  signOutUser,
  setActiveWorkspace,
  syncWorkspaceToCloud,
  saveAssetToCloud,
  archiveAssetInCloud,
  deleteAssetFromCloud,
};

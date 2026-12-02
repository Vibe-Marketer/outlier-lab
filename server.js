import express from 'express';
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authenticateBridgeToken,
  buildAiStatus,
  completeBridgeJob,
  createPairingCode,
  disconnectBridge,
  extractJsonFromText,
  formatBrainContext,
  listConnectedBridges,
  normalizeRoutingConfig,
  pollBridge,
  registerBridge,
  runTextCompletion,
} from './ai-router.js';
import { generateBridgeScript } from './bridge-script.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const CONFIG_FILE = path.join(__dirname, 'config.json');
const BRAINS_DIR = path.join(__dirname, 'data', 'brains');
const DRAFTS_DIR = path.join(__dirname, 'data', 'drafts');
const DRAFTS_INDEX_FILE = path.join(DRAFTS_DIR, 'index.json');
const CLIPS_DIR = path.join(__dirname, 'clips');
const WORKFLOW_FILE = path.join(__dirname, '.github', 'workflows', 'refresh.yml');

const MAX_VIDEO_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB streaming video limit
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);

const app = express();
app.use(express.json({ limit: '50mb' }));

function safeWorkspaceId(raw) {
  return (
    String(raw || 'aisimple')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'aisimple'
  );
}

async function loadConfig() {
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : { creators: [] };
  } catch {
    return { creators: [] };
  }
}

async function saveConfig(config) {
  const tmp = `${CONFIG_FILE}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
  await fs.rename(tmp, CONFIG_FILE);
}

async function loadBrain(wsId) {
  const safeId = safeWorkspaceId(wsId);
  const resolved = path.resolve(BRAINS_DIR, `${safeId}.json`);
  if (!resolved.startsWith(BRAINS_DIR + path.sep)) return null;
  try {
    const raw = await fs.readFile(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function saveBrain(wsId, brain) {
  await fs.mkdir(BRAINS_DIR, { recursive: true });
  const safeId = safeWorkspaceId(wsId);
  const target = path.resolve(BRAINS_DIR, `${safeId}.json`);
  if (!target.startsWith(BRAINS_DIR + path.sep)) {
    throw new Error('Invalid workspace identifier.');
  }
  await fs.writeFile(target, `${JSON.stringify(brain, null, 2)}\n`, 'utf8');
}

function normalizeHandle(raw) {
  return String(raw || '')
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .trim()
    .toLowerCase();
}

// ───────────────────────── Local Subscription Bridge Routes ─────────────────────────

app.get('/api/bridge/script', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="outlier-bridge.mjs"');
  res.setHeader('Cache-Control', 'no-store');
  res.send(generateBridgeScript());
});

app.post('/api/bridge/pair', (req, res) => {
  const deviceLabel = String(req.body?.deviceLabel || '').trim();
  const pairing = createPairingCode(deviceLabel);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, ...pairing });
});

app.post('/api/bridge/register', (req, res) => {
  const result = registerBridge({
    pairCode: req.body?.pairCode,
    deviceName: req.body?.deviceName,
    capabilities: req.body?.capabilities,
  });
  res.set('Cache-Control', 'no-store');
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  res.json(result);
});

app.post('/api/bridge/poll', (req, res) => {
  const bridge = authenticateBridgeToken(req.headers.authorization);
  if (!bridge) {
    return res.status(401).json({ ok: false, message: 'Unauthorized bridge token.' });
  }
  let finished = false;
  const finish = (payload) => {
    if (finished) return;
    finished = true;
    res.set('Cache-Control', 'no-store');
    res.json(payload);
  };
  const cancel = pollBridge(bridge, req.body?.capabilities, finish);
  req.on('close', () => {
    finished = true;
    cancel();
  });
});

app.post('/api/bridge/result', (req, res) => {
  const bridge = authenticateBridgeToken(req.headers.authorization);
  if (!bridge) {
    return res.status(401).json({ ok: false, message: 'Unauthorized bridge token.' });
  }
  const outcome = completeBridgeJob(bridge, req.body || {});
  res.status(outcome.ok ? 200 : 400).json(outcome);
});

app.get('/api/bridge/devices', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, bridges: listConnectedBridges() });
});

app.delete('/api/bridge/devices/:id', (req, res) => {
  const id = String(req.params.id || '').trim();
  const removed = disconnectBridge(id);
  res.json({ ok: removed, bridgeId: id });
});

// ───────────────────────── AI Router & Configuration Routes ─────────────────────────

app.get('/api/ai/status', async (_req, res) => {
  const config = await loadConfig();
  res.set('Cache-Control', 'no-store');
  res.json(buildAiStatus(config.aiRouting));
});

app.get('/api/ai/config', async (_req, res) => {
  const config = await loadConfig();
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, routing: normalizeRoutingConfig(config.aiRouting) });
});

app.post('/api/ai/config', async (req, res) => {
  const config = await loadConfig();
  config.aiRouting = normalizeRoutingConfig(req.body);
  await saveConfig(config);
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true, routing: config.aiRouting, status: buildAiStatus(config.aiRouting) });
});

app.post('/api/ai/test', async (req, res) => {
  const config = await loadConfig();
  const provider = String(req.body?.provider || 'auto').trim().toLowerCase();
  const t0 = Date.now();
  try {
    const out = await runTextCompletion({
      provider,
      routingConfig: config.aiRouting,
      system: 'You are a concise system verification assistant. Reply in one short sentence.',
      prompt: 'Confirm Outlier Lab AI routing is online in under 10 words.',
    });
    res.json({
      ok: true,
      engine: out.engine,
      providerId: out.providerId,
      tier: out.tier,
      latencyMs: out.latencyMs || Date.now() - t0,
      reply: out.text,
      attempts: out.attempts,
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      latencyMs: Date.now() - t0,
      message: String(err?.message || 'AI route test failed'),
      attempts: err?.attempts || [],
    });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  const data = req.body || {};
  let messages = Array.isArray(data.messages) ? data.messages : [];
  if (!messages.length && data.message) {
    const hist = Array.isArray(data.history) ? data.history : [];
    messages = [...hist, { role: 'user', content: String(data.message) }];
  }
  if (!messages.length) {
    return res.status(400).json({ ok: false, message: 'Provide a messages list or message string.' });
  }

  const config = await loadConfig();
  let brain = data.brain && typeof data.brain === 'object' ? data.brain : null;
  if (!brain && data.workspaceId) {
    brain = await loadBrain(data.workspaceId);
  }
  const brainText = formatBrainContext(brain);
  const mode = String(data.mode || 'chief_of_staff').trim();
  const system = [
    `You are Outlier Lab's ${mode.replace(/_/g, ' ')} strategist.`,
    'Give concrete, high-signal, founder-ready advice grounded in short-form hooks, positioning, and offers.',
    brainText ? `\nWorkspace Brain Context:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const transcript = messages
    .slice(-16)
    .map((m) => `${String(m.role || 'user').toUpperCase()}: ${String(m.content || '')}`)
    .join('\n\n');

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt: transcript,
    });
    res.json({
      ok: true,
      reply: out.text,
      engine: out.engine,
      providerId: out.providerId,
      latencyMs: out.latencyMs,
      attempts: out.attempts,
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      message: String(err?.message || 'Chat request failed'),
      attempts: err?.attempts || [],
    });
  }
});

app.post('/api/ai/script', async (req, res) => {
  const data = req.body || {};
  const config = await loadConfig();
  const step = String(data.step || 'draft').trim();
  const brainText = formatBrainContext(data.brain || data.workspaceProfile);
  const system = [
    'You are an elite short-form video scriptwriter using Sandcastles retention pacing and Dan Kennedy magnetic persuasion.',
    brainText ? `\nBrand Context:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = `Execute script studio step "${step}" using the following brief:\n${JSON.stringify(
    {
      topic: data.topic || data.idea || '',
      hook: data.hook || '',
      audience: data.audience || '',
      draft: data.draft || data.script || '',
      notes: data.notes || data.instructions || '',
    },
    null,
    2
  )}`;

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
    });
    res.json({
      ok: true,
      engine: out.engine,
      result: { text: out.text, script: out.text, reply: out.text, engine: out.engine },
    });
  } catch (err) {
    res.status(503).json({ ok: false, message: String(err?.message || 'Script generation failed') });
  }
});

app.post('/api/ai/breakdown', async (req, res) => {
  const data = req.body || {};
  const config = await loadConfig();
  const reel = data.reel && typeof data.reel === 'object' ? data.reel : {};
  const brainText = formatBrainContext(data.workspaceProfile);
  const system = [
    'Analyze the provided short-form video and return strictly valid JSON with keys:',
    '{ "summary": string, "idea": { "coreAngle": string, "whyItWorked": string }, "hook": { "openingLine": string, "madLib": string, "alignment": string }, "storytelling": { "format": string, "tactics": string[] }, "visual": { "layout": string, "pacing": string }, "kennedyAudit": { "archetype": string, "score": number, "notes": string } }',
    brainText ? `\nWorkspace Context:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = `Break down this video:\n${JSON.stringify(
    {
      shortCode: data.shortCode || reel.shortCode || '',
      creator: reel.creator_username || reel.creator || '',
      caption: String(reel.caption || '').slice(0, 1500),
      transcript: String(reel.transcript || '').slice(0, 4000),
      plays: reel.plays || 0,
    },
    null,
    2
  )}`;

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      jsonMode: true,
    });
    const parsed = extractJsonFromText(out.text) || { summary: out.text };
    res.json({ ok: true, engine: out.engine, breakdown: parsed, latencyMs: out.latencyMs });
  } catch (err) {
    res.status(503).json({ ok: false, message: String(err?.message || 'Video breakdown failed') });
  }
});

app.post('/api/ai/arsenal', async (req, res) => {
  const data = req.body || {};
  const toolType = String(data.toolType || '').trim();
  if (!toolType) {
    return res.status(400).json({ ok: false, message: 'Provide a toolType.' });
  }
  const config = await loadConfig();
  let brain = data.brain && typeof data.brain === 'object' ? data.brain : null;
  if (!brain && data.workspaceId) brain = await loadBrain(data.workspaceId);
  const brainText = formatBrainContext(brain);
  const system = [
    `You are Outlier Lab's ${toolType.replace(/_/g, ' ')} creative director. Produce crisp, ready-to-publish Markdown output.`,
    brainText ? `\nWorkspace Brain:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  const prompt = `Generate "${toolType}" asset for these inputs:\n${JSON.stringify(data.params || {}, null, 2)}`;

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
    });
    res.json({
      ok: true,
      engine: out.engine,
      fullMarkdown: out.text,
      reply: out.text,
      latencyMs: out.latencyMs,
    });
  } catch (err) {
    res.status(503).json({ ok: false, message: String(err?.message || 'Arsenal generation failed') });
  }
});

app.get('/api/ai/batch', (_req, res) => {
  res.json({ running: false, completed: 0, total: 0, results: [] });
});

// ───────────────────────── Core Studio State & Brain Routes ─────────────────────────

app.get('/api/state', async (_req, res) => {
  const config = await loadConfig();
  const token = process.env.APIFY_TOKEN || '';
  res.set('Cache-Control', 'no-store');
  res.json({
    tokenSet: Boolean(token && token.startsWith('apify_api_')),
    tokenPrefix: token ? 'configured' : '',
    creators: config.creators || [],
    scopes: config.scopes || [],
    workspaces: config.workspaces || [],
    singleVideos: config.singleVideos || [],
    research: config.research || {},
    refresh: config.refresh || {},
    aiRouting: normalizeRoutingConfig(config.aiRouting),
    jobs: [],
  });
});

app.get('/api/brain', async (req, res) => {
  const rawWs = req.query.workspace || req.query.workspaceId || 'aisimple';
  const wsId = safeWorkspaceId(rawWs);
  const brain = await loadBrain(wsId);
  res.json({ ok: true, workspaceId: wsId, exists: brain !== null, brain });
});

app.post('/api/brain', async (req, res) => {
  const wsId = safeWorkspaceId(req.body?.workspaceId);
  const brain = req.body?.brain;
  if (!brain || typeof brain !== 'object') {
    return res.status(400).json({ ok: false, message: 'Provide a brain object.' });
  }
  await saveBrain(wsId, brain);
  res.json({ ok: true, workspaceId: wsId, zerodrive: { ok: false, connected: false } });
});

app.post('/api/workspaces', async (req, res) => {
  const workspaces = req.body?.workspaces;
  if (!Array.isArray(workspaces)) {
    return res.status(400).json({ ok: false, message: 'Provide a workspaces list.' });
  }
  const config = await loadConfig();
  config.workspaces = workspaces.slice(0, 25);
  await saveConfig(config);
  res.json({ ok: true, workspaces: config.workspaces });
});

app.post('/api/scopes', async (req, res) => {
  const { id, name, description = '' } = req.body || {};
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(id) || typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ message: 'Use a valid list ID and name.' });
  }
  const config = await loadConfig();
  const scopes = Array.isArray(config.scopes) ? config.scopes : [];
  if (!scopes.some((s) => s.id === id)) {
    config.scopes = [...scopes, { id, name: name.trim(), description: String(description).slice(0, 300) }];
    await saveConfig(config);
  }
  res.json({ scopes: config.scopes || [] });
});

app.post('/api/creators', async (req, res) => {
  const handle = normalizeHandle(req.body?.handle);
  if (!handle) {
    return res.status(400).json({ message: 'Provide a valid handle.' });
  }
  const config = await loadConfig();
  const creators = Array.isArray(config.creators) ? config.creators : [];
  const existing = creators.find((c) => c.handle === handle);
  const incomingScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : [];
  if (existing) {
    existing.scopes = [...new Set([...(existing.scopes || []), ...incomingScopes])];
  } else {
    creators.push({
      handle,
      name: req.body?.name || handle,
      followers: Number(req.body?.followers) || 0,
      posts: Number(req.body?.posts) || 0,
      verified: Boolean(req.body?.verified),
      private: Boolean(req.body?.private),
      profilePic: req.body?.profilePic || '',
      scopes: incomingScopes,
      trackingEnabled: true,
    });
  }
  config.creators = creators;
  await saveConfig(config);
  res.json({ ok: true, creators });
});

app.post('/api/creators/import', async (req, res) => {
  const rawHandles = Array.isArray(req.body?.handles) ? req.body.handles : [];
  const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes : [];
  const config = await loadConfig();
  const creators = Array.isArray(config.creators) ? config.creators : [];
  let added = 0;
  for (const raw of rawHandles.slice(0, 25)) {
    const handle = normalizeHandle(raw);
    if (!handle) continue;
    const existing = creators.find((c) => c.handle === handle);
    if (existing) {
      existing.scopes = [...new Set([...(existing.scopes || []), ...scopes])];
    } else {
      creators.push({
        handle,
        name: handle,
        followers: 0,
        posts: 0,
        verified: false,
        private: false,
        profilePic: '',
        scopes,
        trackingEnabled: true,
      });
      added += 1;
    }
  }
  config.creators = creators;
  await saveConfig(config);
  res.json({ ok: true, added, creators });
});

app.post('/api/creators/:handle', async (req, res) => {
  const handle = normalizeHandle(req.params.handle);
  const config = await loadConfig();
  const creators = Array.isArray(config.creators) ? config.creators : [];
  const creator = creators.find((c) => c.handle === handle);
  if (!creator) {
    return res.status(404).json({ message: 'Creator not found.' });
  }
  if (Array.isArray(req.body?.scopes)) creator.scopes = req.body.scopes;
  if (typeof req.body?.trackingEnabled === 'boolean') creator.trackingEnabled = req.body.trackingEnabled;
  await saveConfig(config);
  res.json({ ok: true, creator, creators });
});

app.delete('/api/creators/:handle', async (req, res) => {
  const handle = normalizeHandle(req.params.handle);
  const config = await loadConfig();
  config.creators = (config.creators || []).filter((c) => c.handle !== handle);
  await saveConfig(config);
  res.json({ ok: true, creators: config.creators });
});

app.get('/api/schedule', async (_req, res) => {
  try {
    const content = await fs.readFile(WORKFLOW_FILE, 'utf8');
    if (/^\s*#\s*schedule:/m.test(content)) {
      return res.json({ cron: 'off' });
    }
    const match = content.match(/-\s*cron:\s*"([^"]+)"/);
    return res.json({ cron: match ? match[1] : null });
  } catch {
    return res.json({ cron: null });
  }
});

async function loadDraftsIndex() {
  try {
    const raw = await fs.readFile(DRAFTS_INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveDraftsIndex(drafts) {
  await fs.mkdir(DRAFTS_DIR, { recursive: true });
  const tmp = `${DRAFTS_INDEX_FILE}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(drafts, null, 2)}\n`, 'utf8');
  await fs.rename(tmp, DRAFTS_INDEX_FILE);
}

function safeDraftId(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '')
    .slice(0, 80);
  return cleaned || `draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

app.get('/api/analyzer/drafts', async (req, res) => {
  const rawWs = req.query.workspace || req.query.workspaceId || 'aisimple';
  const wsId = String(rawWs).toLowerCase() === 'all' ? 'all' : safeWorkspaceId(rawWs);
  const allDrafts = await loadDraftsIndex();
  const filtered = wsId === 'all' ? allDrafts : allDrafts.filter((d) => (d.workspaceId || 'aisimple') === wsId);
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    workspaceId: wsId,
    maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
    count: filtered.length,
    drafts: filtered,
  });
});

app.post('/api/analyzer/upload', async (req, res) => {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();

  // Case 1: Attach an existing captured clip by shortCode (JSON body)
  if (contentType.includes('application/json')) {
    const shortCode = String(req.body?.shortCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const wsId = safeWorkspaceId(req.body?.workspaceId || req.body?.workspace || 'aisimple');
    const parentId = req.body?.parentDraftId ? safeDraftId(req.body.parentDraftId) : '';
    const title = String(req.body?.title || shortCode || 'Captured Clip').trim().slice(0, 160);
    if (!shortCode) {
      return res.status(400).json({ ok: false, message: 'Provide shortCode or upload raw video bytes.' });
    }
    const clipPath = path.resolve(CLIPS_DIR, `${shortCode}.mp4`);
    if (!clipPath.startsWith(CLIPS_DIR + path.sep)) {
      return res.status(400).json({ ok: false, message: 'Invalid clip shortCode.' });
    }
    try {
      const stat = await fs.stat(clipPath);
      const drafts = await loadDraftsIndex();
      let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
      const nowIso = new Date().toISOString();
      if (!draft) {
        draft = {
          draftId: safeDraftId(`draft_${Date.now()}_${shortCode.slice(0, 8)}`),
          workspaceId: wsId,
          title,
          latestVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          versions: [],
        };
        drafts.unshift(draft);
      }
      const nextVer = (draft.versions?.length || 0) + 1;
      const verEntry = {
        version: nextVer,
        filename: `${shortCode}.mp4`,
        fileSize: stat.size,
        videoUrl: `/clips/${encodeURIComponent(shortCode)}.mp4`,
        localPath: clipPath,
        createdAt: nowIso,
      };
      draft.versions.push(verEntry);
      draft.latestVersion = nextVer;
      draft.updatedAt = nowIso;
      await saveDraftsIndex(drafts);
      return res.json({ ok: true, draftId: draft.draftId, version: nextVer, draft, maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES });
    } catch {
      return res.status(404).json({ ok: false, message: `Clip "${shortCode}.mp4" not found.` });
    }
  }

  // Case 2: True streaming binary video upload (up to 2 GB, zero RAM buffering)
  const contentLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_VIDEO_UPLOAD_BYTES) {
    return res.status(413).json({ ok: false, message: 'Video exceeds 2 GB limit.' });
  }

  const wsId = safeWorkspaceId(req.query.workspace || req.query.workspaceId || 'aisimple');
  const rawName = String(req.query.filename || 'draft.mp4').trim();
  const ext = path.extname(rawName).toLowerCase() || '.mp4';
  if (!ALLOWED_VIDEO_EXTS.has(ext)) {
    return res.status(400).json({ ok: false, message: `Unsupported video format "${ext}". Use .mp4, .mov, .m4v, .webm, or .mkv.` });
  }

  await fs.mkdir(DRAFTS_DIR, { recursive: true });
  const drafts = await loadDraftsIndex();
  const parentId = req.query.parentDraftId ? safeDraftId(req.query.parentDraftId) : '';
  let draft = parentId ? drafts.find((d) => d.draftId === parentId) : null;
  const draftId = draft ? draft.draftId : safeDraftId(`draft_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
  const nextVer = draft ? (draft.versions?.length || 0) + 1 : 1;
  const storedFilename = `${draftId}_v${nextVer}${ext}`;
  const targetPath = path.resolve(DRAFTS_DIR, storedFilename);
  if (!targetPath.startsWith(DRAFTS_DIR + path.sep)) {
    return res.status(400).json({ ok: false, message: 'Invalid upload destination.' });
  }

  const writer = createWriteStream(targetPath);
  let receivedBytes = 0;
  let aborted = false;

  const cleanupFile = async () => {
    try {
      await fs.unlink(targetPath);
    } catch {}
  };

  req.on('data', (chunk) => {
    if (aborted) return;
    receivedBytes += chunk.length;
    if (receivedBytes > MAX_VIDEO_UPLOAD_BYTES) {
      aborted = true;
      req.pause();
      writer.destroy();
      cleanupFile().finally(() => {
        if (!res.headersSent) {
          res.status(413).json({ ok: false, message: 'Video exceeds 2 GB limit.' });
        }
      });
      return;
    }
    if (!writer.write(chunk)) {
      req.pause();
      writer.once('drain', () => {
        if (!aborted) req.resume();
      });
    }
  });

  req.on('error', () => {
    if (aborted) return;
    aborted = true;
    writer.destroy();
    cleanupFile().finally(() => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, message: 'Upload stream interrupted.' });
      }
    });
  });

  req.on('end', () => {
    if (aborted) return;
    writer.end();
  });

  writer.on('error', () => {
    if (aborted) return;
    aborted = true;
    cleanupFile().finally(() => {
      if (!res.headersSent) {
        res.status(500).json({ ok: false, message: 'Failed writing video draft to disk.' });
      }
    });
  });

  writer.on('finish', async () => {
    if (aborted) return;
    if (receivedBytes <= 0) {
      await cleanupFile();
      return res.status(400).json({ ok: false, message: 'Empty upload body.' });
    }
    const nowIso = new Date().toISOString();
    const cleanTitle =
      String(req.query.title || '').trim().slice(0, 160) ||
      path.basename(rawName, ext).replace(/[_-]+/g, ' ').trim().slice(0, 160) ||
      'Untitled Draft';

    if (!draft) {
      draft = {
        draftId,
        workspaceId: wsId,
        title: cleanTitle,
        latestVersion: nextVer,
        createdAt: nowIso,
        updatedAt: nowIso,
        versions: [],
      };
      drafts.unshift(draft);
    }
    draft.versions.push({
      version: nextVer,
      filename: storedFilename,
      originalName: rawName.slice(0, 160),
      fileSize: receivedBytes,
      videoUrl: `/data/drafts/${encodeURIComponent(storedFilename)}`,
      localPath: targetPath,
      createdAt: nowIso,
    });
    draft.latestVersion = nextVer;
    draft.updatedAt = nowIso;
    await saveDraftsIndex(drafts);
    res.json({
      ok: true,
      draftId: draft.draftId,
      version: nextVer,
      fileSize: receivedBytes,
      maxUploadBytes: MAX_VIDEO_UPLOAD_BYTES,
      draft,
    });
  });
});

app.post('/api/analyzer/run', async (req, res) => {
  const data = req.body || {};
  const draftId = safeDraftId(data.draftId || '');
  const wsId = safeWorkspaceId(data.workspaceId || data.workspace || 'aisimple');
  const drafts = await loadDraftsIndex();
  const draft = drafts.find((d) => d.draftId === draftId);
  if (!draft || !Array.isArray(draft.versions) || !draft.versions.length) {
    return res.status(404).json({ ok: false, message: `Draft video not found for "${draftId}".` });
  }

  const latestVer = draft.versions[draft.versions.length - 1];
  const title = String(data.title || draft.title || 'Untitled Draft').trim().slice(0, 160);
  const scriptHint = String(data.scriptHint || '').trim().slice(0, 6000);
  draft.title = title;

  const config = await loadConfig();
  const brain = (data.workspaceBrain && typeof data.workspaceBrain === 'object' ? data.workspaceBrain : null) || (await loadBrain(wsId));
  const brainText = formatBrainContext(brain);

  const system = [
    'You are Outlier Lab Reel Analyzer. Audit this unposted short-form video cut and return STRICTLY VALID JSON with keys:',
    '{ "overallScore": number (0-100), "verdict": string, "summary": string, "dimensions": { "hook": number, "pacing": number, "audio": number, "visuals": number, "cta": number }, "predictedViewsRange": { "low": number, "high": number, "confidence": "Low"|"Medium"|"High", "rationale": string }, "timeline": [{ "sec": number, "timeLabel": string, "score": number, "status": "Strong"|"Watch"|"Dip", "note": string }], "energyDips": [], "fixBeforePosting": [{ "priority": "P1 High"|"P2 Medium", "timestamp": string, "issue": string, "fix": string }], "rewrittenHooks": [string, string, string], "rewrittenCtas": [string, string], "onScreenText": [string] }',
    brainText ? `\nWorkspace Context:\n${brainText}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const sizeMb = ((Number(latestVer.fileSize) || 0) / (1024 * 1024)).toFixed(1);
  const prompt = `Analyze draft "${title}" (v${latestVer.version}, file "${latestVer.originalName || latestVer.filename}", ${sizeMb} MB).${scriptHint ? `\nScript / Goal Hint:\n${scriptHint}` : ''}`;

  try {
    const out = await runTextCompletion({
      provider: String(data.provider || 'auto'),
      routingConfig: config.aiRouting,
      system,
      prompt,
      jsonMode: true,
    });
    const parsed = extractJsonFromText(out.text);
    const analysis =
      parsed && typeof parsed === 'object'
        ? parsed
        : {
            overallScore: 78,
            verdict: 'Needs Hook Polish',
            summary: out.text,
            dimensions: { hook: 76, pacing: 80, audio: 78, visuals: 78, cta: 75 },
            predictedViewsRange: { low: 8000, high: 45000, confidence: 'Medium', rationale: 'Based on draft brief & pacing structure.' },
            timeline: [{ sec: 0, timeLabel: '0:00', score: 78, status: 'Watch', note: out.text.slice(0, 160) }],
            energyDips: [],
            fixBeforePosting: [],
            rewrittenHooks: [],
            rewrittenCtas: [],
            onScreenText: [],
          };

    const nowIso = new Date().toISOString();
    latestVer.analysis = analysis;
    latestVer.analyzedAt = nowIso;
    latestVer.engine = out.engine;
    draft.overallScore = analysis.overallScore ?? draft.overallScore;
    draft.updatedAt = nowIso;
    await saveDraftsIndex(drafts);

    res.json({
      ok: true,
      draftId: draft.draftId,
      version: latestVer.version,
      engine: out.engine,
      draft,
      analysis,
    });
  } catch (err) {
    res.status(503).json({
      ok: false,
      message: String(err?.message || 'Draft analysis failed — connect Local Bridge or configure a backup AI provider.'),
    });
  }
});

app.get('/api/mcp/servers', (_req, res) => {
  res.json({ ok: true, servers: [] });
});

app.get('/api/zerodrive/status', (_req, res) => {
  res.json({ ok: true, connected: false, configured: false, vaultRoot: 'OutlierLab' });
});

app.get('/api/zerodrive/files', (_req, res) => {
  res.json({ ok: true, files: [] });
});

app.get('/api/composio/status', (_req, res) => {
  res.json({ ok: true, configured: false, connected: false });
});

app.get('/api/composio/toolkits', (_req, res) => {
  res.json({ ok: true, toolkits: [] });
});

app.get('/api/composio/connections', (_req, res) => {
  res.json({ ok: true, connections: [] });
});

app.get('/api/composio/tools', (_req, res) => {
  res.json({ ok: true, tools: [] });
});

app.post('/api/health/test', async (req, res) => {
  const config = await loadConfig();
  const status = buildAiStatus(config.aiRouting);
  const live = Boolean(req.body?.live);
  let aiResult = {
    ok: Boolean(status.default),
    engine: status.default || 'none',
    latencyMs: 0,
    preview: status.default ? `Ready via ${status.default}` : 'No bridge or server AI key active yet',
  };
  let reply = '';
  let hint = '';

  if (live) {
    const t0 = Date.now();
    try {
      const out = await runTextCompletion({
        provider: String(req.body?.provider || 'auto'),
        routingConfig: config.aiRouting,
        system: 'Reply in under 8 words confirming live readiness.',
        prompt: 'Outlier Lab end-to-end ping.',
      });
      reply = out.text;
      aiResult = {
        ok: true,
        engine: out.engine,
        latencyMs: out.latencyMs || Date.now() - t0,
        preview: out.text,
        attempts: out.attempts,
      };
    } catch (err) {
      aiResult = {
        ok: false,
        engine: 'none',
        latencyMs: Date.now() - t0,
        error: String(err?.message || 'AI test failed'),
        attempts: err?.attempts || [],
      };
      hint = 'Pair a Local Subscription Bridge in Settings → AI Engine & Bridge, or configure GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY / OPENROUTER_API_KEY / FAL_KEY in Settings → Secrets.';
    }
  }

  res.json({
    ok: aiResult.ok,
    engine: aiResult.engine,
    latencyMs: aiResult.latencyMs,
    reply,
    hint,
    checkedAt: new Date().toISOString(),
    results: {
      ai: aiResult,
      bridge: { ok: status.bridgeCount > 0, count: status.bridgeCount },
      zerodrive: { ok: false, connected: false },
      composio: { ok: false, configured: false },
    },
  });
});

app.post('/api/videos/analyze', async (req, res) => {
  const url = String(req.body?.url || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return res.status(400).json({ ok: false, message: 'Provide a valid video URL.' });
  }
  const shortCode = req.body?.id || `vid_${Date.now()}`;
  const entry = {
    id: shortCode,
    shortCode,
    url,
    platform: String(req.body?.platform || 'instagram').slice(0, 24),
    workspace: String(req.body?.workspace || 'aisimple').slice(0, 60),
    tag: String(req.body?.tag || '').slice(0, 80),
    creator_username: String(req.body?.tag || 'custom').replace(/^@+/, ''),
    title: '',
    caption: '',
    transcript: String(req.body?.transcript || '').slice(0, 12000),
    plays: 0,
    likes: 0,
    comments: 0,
    duration: 0,
    thumbUrl: '',
    createdAt: new Date().toISOString(),
  };
  const config = await loadConfig();
  const saved = Array.isArray(config.singleVideos) ? config.singleVideos : [];
  config.singleVideos = [entry, ...saved.filter((v) => v.url !== url && v.shortCode !== shortCode)].slice(0, 100);
  await saveConfig(config);
  res.json({ ok: true, video: entry, singleVideos: config.singleVideos });
});

// Fallback for unmigrated optional external scraper / CLI API endpoints
app.use('/api', (_req, res) => {
  res.status(501).json({
    ok: false,
    error: 'not_configured',
    message: 'This optional local integration is not active in the web runtime.',
  });
});

// ───────────────────────── Static Routes ─────────────────────────

app.get('/ai-bridge-ui.js', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'ai-bridge-ui.js'));
});

app.get('/dist/firebase-client.bundle.js', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'dist', 'firebase-client.bundle.js'));
});

app.use('/thumbs', express.static(path.join(__dirname, 'thumbs'), { maxAge: '1d' }));
app.use('/clips', express.static(path.join(__dirname, 'clips'), { maxAge: '1d' }));
app.use('/data', express.static(path.join(__dirname, 'data')));

app.get(['/admin', '/admin/', '/admin.html'], (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get(['/', '/index.html'], (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Outlier Lab server running on http://${HOST}:${PORT}`);
});

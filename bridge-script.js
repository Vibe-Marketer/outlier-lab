// Generates the self-contained, zero-dependency local bridge daemon (outlier-bridge.mjs)
// with 24/7 background service installation (macOS LaunchAgent + native Cocoa Menu Bar app,
// Windows Startup VBS launcher, Linux systemd/detached daemon) and zero-touch content-hash
// auto-updates so users install once and never uninstall, reinstall, or re-pair.

import crypto from 'node:crypto';

export const MENU_BAR_SWIFT_SOURCE = `import Cocoa
import Foundation

@MainActor
final class OutlierBridgeMenuApp: NSObject, NSApplicationDelegate {
    private var statusItem: NSStatusItem!
    private var timer: Timer?

    private let homeDir = FileManager.default.homeDirectoryForCurrentUser
    private var statusFileURL: URL {
        homeDir.appendingPathComponent(".outlier-lab/bridge-status.json")
    }
    private var configFileURL: URL {
        homeDir.appendingPathComponent(".outlier-lab/bridge.json")
    }
    private var scriptFilePath: String {
        homeDir.appendingPathComponent(".outlier-lab/outlier-bridge.mjs").path
    }
    private var logFilePath: String {
        homeDir.appendingPathComponent("Library/Logs/OutlierLab/bridge.log").path
    }
    private let nodeExecPath = "__NODE_EXEC_PATH__"

    private var currentServer = "https://outlier.aisimple.co"

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        refreshStatus()
        timer = Timer.scheduledTimer(withTimeInterval: 3.0, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.refreshStatus()
            }
        }
    }

    private func loadJsonObject(_ url: URL) -> [String: Any]? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    private func formatAgo(_ epochMs: Double?) -> String {
        guard let ms = epochMs, ms > 0 else { return "never" }
        let diff = max(0, Int((Date().timeIntervalSince1970 * 1000.0 - ms) / 1000.0))
        if diff < 60 { return "\\(diff)s ago" }
        if diff < 3600 { return "\\(diff / 60)m ago" }
        return "\\(diff / 3600)h ago"
    }

    private func buildStatusIcon(state: String) -> NSImage? {
        let symbolName = (state == "offline") ? "bolt.slash" : "bolt.fill"
        guard let base = NSImage(systemSymbolName: symbolName, accessibilityDescription: "Outlier Bridge") else {
            return nil
        }
        let color: NSColor
        switch state {
        case "connected":
            color = .systemGreen
        case "reconnecting":
            color = .systemOrange
        default:
            color = .secondaryLabelColor
        }
        let config = NSImage.SymbolConfiguration(paletteColors: [color])
        if let colored = base.withSymbolConfiguration(config) {
            colored.isTemplate = false
            return colored
        }
        base.isTemplate = true
        return base
    }

    private func refreshStatus() {
        let status = loadJsonObject(statusFileURL) ?? [:]
        let config = loadJsonObject(configFileURL) ?? [:]

        let server = (status["server"] as? String)
            ?? (config["server"] as? String)
            ?? "https://outlier.aisimple.co"
        if !server.isEmpty { currentServer = server }

        let deviceName = (status["deviceName"] as? String)
            ?? (config["deviceName"] as? String)
            ?? Host.current().localizedName
            ?? "This Mac"

        let rawState = (status["state"] as? String) ?? "offline"
        let updatedAt = (status["updatedAt"] as? Double) ?? 0
        let lastHeartbeatAt = (status["lastHeartbeatAt"] as? Double)
        let jobsCompleted = (status["jobsCompleted"] as? Int) ?? 0
        let ageSec = updatedAt > 0 ? (Date().timeIntervalSince1970 * 1000.0 - updatedAt) / 1000.0 : 9999.0

        let effectiveState: String
        if rawState == "connected" && ageSec <= 90.0 {
            effectiveState = "connected"
        } else if rawState == "reconnecting" && ageSec <= 120.0 {
            effectiveState = "reconnecting"
        } else {
            effectiveState = "offline"
        }

        if let button = statusItem.button {
            if let img = buildStatusIcon(state: effectiveState) {
                button.image = img
                button.title = ""
            } else {
                button.image = nil
                button.title = (effectiveState == "connected") ? "⚡" : "⚡✕"
            }
            button.toolTip = "Outlier Lab Bridge — \\(effectiveState.capitalized) (\\(deviceName))"
        }

        let caps = (status["capabilities"] as? [String: Any]) ?? [:]
        var cliNames: [String] = []
        if (caps["aside"] as? Bool) == true { cliNames.append("Aside") }
        if (caps["codex"] as? Bool) == true { cliNames.append("Codex") }
        if (caps["claude"] as? Bool) == true { cliNames.append("Claude") }
        if (caps["gemini_cli"] as? Bool) == true { cliNames.append("Gemini") }
        if (caps["ollama"] as? Bool) == true { cliNames.append("Ollama") }
        if (caps["zerodrive"] as? Bool) == true { cliNames.append("ZeroDrive") }
        if (caps["ffmpeg"] as? Bool) == true { cliNames.append("ffmpeg") }
        if (caps["ytdlp"] as? Bool) == true { cliNames.append("yt-dlp") }
        let cliLine = cliNames.isEmpty ? "None detected yet" : cliNames.joined(separator: " · ")

        let headerTitle: String
        switch effectiveState {
        case "connected":
            headerTitle = "● Connected — \\(deviceName)"
        case "reconnecting":
            headerTitle = "○ Reconnecting… — \\(deviceName)"
        default:
            headerTitle = "● Offline — \\(deviceName)"
        }

        let menu = NSMenu()
        let headerItem = NSMenuItem(title: headerTitle, action: nil, keyEquivalent: "")
        headerItem.isEnabled = false
        menu.addItem(headerItem)

        let serverItem = NSMenuItem(title: "Server: \\(currentServer)", action: nil, keyEquivalent: "")
        serverItem.isEnabled = false
        menu.addItem(serverItem)

        let cliItem = NSMenuItem(title: "CLIs: \\(cliLine)", action: nil, keyEquivalent: "")
        cliItem.isEnabled = false
        menu.addItem(cliItem)

        let statsItem = NSMenuItem(
            title: "Last heartbeat: \\(formatAgo(lastHeartbeatAt)) · Jobs run: \\(jobsCompleted)",
            action: nil,
            keyEquivalent: ""
        )
        statsItem.isEnabled = false
        menu.addItem(statsItem)

        let curVer = (status["bridgeVersion"] as? String) ?? ""
        let latestVer = (status["latestBridgeVersion"] as? String) ?? ""
        let verLabel: String
        if !curVer.isEmpty && !latestVer.isEmpty && curVer != latestVer {
            verLabel = "Version: v\\(curVer) (updating to v\\(latestVer)…)"
        } else if !curVer.isEmpty {
            verLabel = "Version: v\\(curVer) · Auto-update ON"
        } else {
            verLabel = "Auto-update: ON"
        }
        let verItem = NSMenuItem(title: verLabel, action: nil, keyEquivalent: "")
        verItem.isEnabled = false
        menu.addItem(verItem)

        menu.addItem(NSMenuItem.separator())

        let openItem = NSMenuItem(title: "Open Outlier Lab", action: #selector(openOutlierLab), keyEquivalent: "o")
        openItem.target = self
        menu.addItem(openItem)

        let verifyItem = NSMenuItem(title: "Verify Connection Now", action: #selector(verifyConnection), keyEquivalent: "v")
        verifyItem.target = self
        menu.addItem(verifyItem)

        let updateItem = NSMenuItem(title: "Check for Updates…", action: #selector(checkForUpdates), keyEquivalent: "u")
        updateItem.target = self
        menu.addItem(updateItem)

        let restartItem = NSMenuItem(title: "Restart Bridge Daemon", action: #selector(restartDaemon), keyEquivalent: "r")
        restartItem.target = self
        menu.addItem(restartItem)

        let logItem = NSMenuItem(title: "View Bridge Log", action: #selector(viewLog), keyEquivalent: "l")
        logItem.target = self
        menu.addItem(logItem)

        menu.addItem(NSMenuItem.separator())

        let uninstallItem = NSMenuItem(title: "Disconnect & Uninstall Bridge", action: #selector(uninstallBridge), keyEquivalent: "")
        uninstallItem.target = self
        menu.addItem(uninstallItem)

        let quitItem = NSMenuItem(title: "Quit Menu Bar Icon (Daemon Keeps Running)", action: #selector(quitMenuOnly), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    private func spawnDetached(_ executable: String, _ arguments: [String]) {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: executable)
        proc.arguments = arguments
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        try? proc.run()
    }

    @objc private func openOutlierLab() {
        if let url = URL(string: currentServer) {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func verifyConnection() {
        refreshStatus()
        let base = currentServer.hasSuffix("/") ? String(currentServer.dropLast()) : currentServer
        if let url = URL(string: "\\(base)/#/settings") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func checkForUpdates() {
        let nodeBin = FileManager.default.isExecutableFile(atPath: nodeExecPath)
            ? nodeExecPath
            : (FileManager.default.isExecutableFile(atPath: "/opt/homebrew/bin/node") ? "/opt/homebrew/bin/node" : "/usr/local/bin/node")
        spawnDetached(nodeBin, [scriptFilePath, "--update"])
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
            self?.refreshStatus()
        }
    }

    @objc private func restartDaemon() {
        let uid = getuid()
        spawnDetached("/bin/launchctl", ["kickstart", "-k", "gui/\\(uid)/co.aisimple.outlier-bridge"])
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) { [weak self] in
            self?.refreshStatus()
        }
    }

    @objc private func viewLog() {
        if !FileManager.default.fileExists(atPath: logFilePath) {
            let dir = (logFilePath as NSString).deletingLastPathComponent
            try? FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
            FileManager.default.createFile(atPath: logFilePath, contents: Data())
        }
        spawnDetached("/usr/bin/open", [logFilePath])
    }

    @objc private func uninstallBridge() {
        let nodeBin = FileManager.default.isExecutableFile(atPath: nodeExecPath)
            ? nodeExecPath
            : (FileManager.default.isExecutableFile(atPath: "/opt/homebrew/bin/node") ? "/opt/homebrew/bin/node" : "/usr/local/bin/node")
        spawnDetached(nodeBin, [scriptFilePath, "--uninstall"])
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            NSApp.terminate(nil)
        }
    }

    @objc private func quitMenuOnly() {
        NSApp.terminate(nil)
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = OutlierBridgeMenuApp()
    app.delegate = delegate
    app.run()
}
`;

export const MENU_BAR_VERSION = crypto.createHash('sha256').update(MENU_BAR_SWIFT_SOURCE, 'utf8').digest('hex').slice(0, 12);

let _cachedBridgeScriptInfo = null;

function buildRawBridgeScriptTemplate() {
  return `#!/usr/bin/env node
/**
 * Outlier Lab — Local Subscription Bridge (outlier-bridge.mjs)
 *
 * Connects your local CLI subscriptions (Aside Browser, Codex CLI, Claude Code CLI,
 * Gemini CLI, Ollama) and optional ZeroDrive / ffmpeg video tools outbound over HTTPS
 * to Outlier Lab. Auto-updates itself and the macOS Menu Bar app safely in place
 * without ever losing pairing credentials (~/.outlier-lab/bridge.json).
 * Zero npm packages required (Node 18+).
 *
 * Usage:
 *   1-time 24/7 background + Menu Bar install:
 *     node outlier-bridge.mjs --server "https://outlier.aisimple.co" --pair "OL-XXXX-XXXX" --install
 *   Status / Update / Restart / Uninstall:
 *     node ~/.outlier-lab/outlier-bridge.mjs --status
 *     node ~/.outlier-lab/outlier-bridge.mjs --update
 *     node ~/.outlier-lab/outlier-bridge.mjs --restart
 *     node ~/.outlier-lab/outlier-bridge.mjs --uninstall
 *   Foreground debug mode:
 *     node outlier-bridge.mjs --server "https://outlier.aisimple.co" --pair "OL-XXXX-XXXX"
 */

import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);

const BRIDGE_VERSION = '__BRIDGE_VERSION__';
const MENU_BAR_VERSION = ${JSON.stringify(MENU_BAR_VERSION)};
const AUTO_UPDATE_COOLDOWN_MS = 10 * 60 * 1000;

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const WHICH_BIN = IS_WIN ? 'where' : 'which';

const HOME_DIR = os.homedir();
const CONFIG_DIR = path.join(HOME_DIR, '.outlier-lab');
const INSTALLED_SCRIPT_PATH = path.join(CONFIG_DIR, 'outlier-bridge.mjs');
const CREDS_FILE = path.join(CONFIG_DIR, 'bridge.json');
const STATUS_FILE = path.join(CONFIG_DIR, 'bridge-status.json');
const UPDATE_STATE_FILE = path.join(CONFIG_DIR, 'update-state.json');
const MENU_VERSION_FILE = path.join(CONFIG_DIR, 'menu-bar-version.txt');
const LOG_DIR = IS_MAC ? path.join(HOME_DIR, 'Library', 'Logs', 'OutlierLab') : CONFIG_DIR;
const LOG_FILE = path.join(LOG_DIR, 'bridge.log');

const DAEMON_LABEL = 'co.aisimple.outlier-bridge';
const MENU_LABEL = 'co.aisimple.outlier-bridge-menu';
const LAUNCH_AGENTS_DIR = path.join(HOME_DIR, 'Library', 'LaunchAgents');
const DAEMON_PLIST_PATH = path.join(LAUNCH_AGENTS_DIR, \`\${DAEMON_LABEL}.plist\`);
const MENU_PLIST_PATH = path.join(LAUNCH_AGENTS_DIR, \`\${MENU_LABEL}.plist\`);
const MENU_APP_DIR = path.join(HOME_DIR, 'Applications', 'Outlier Bridge.app');
const MENU_APP_BIN = path.join(MENU_APP_DIR, 'Contents', 'MacOS', 'OutlierBridgeMenu');
const MENU_APP_PLIST = path.join(MENU_APP_DIR, 'Contents', 'Info.plist');
const WIN_STARTUP_VBS = process.env.APPDATA
  ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'OutlierLabBridge.vbs')
  : '';

const MENU_BAR_SWIFT_SOURCE = ${JSON.stringify(MENU_BAR_SWIFT_SOURCE)};

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--server' && argv[i + 1]) out.server = argv[++i];
    else if (arg === '--pair' && argv[i + 1]) out.pair = argv[++i];
    else if (arg === '--name' && argv[i + 1]) out.name = argv[++i];
    else if (arg === '--ollama-url' && argv[i + 1]) out.ollamaUrl = argv[++i];
    else if (arg === '--install') out.install = true;
    else if (arg === '--daemon') out.daemon = true;
    else if (arg === '--status') out.status = true;
    else if (arg === '--update') out.update = true;
    else if (arg === '--sync-menu') out.syncMenu = true;
    else if (arg === '--no-auto-update') out.noAutoUpdate = true;
    else if (arg === '--restart') out.restart = true;
    else if (arg === '--uninstall') out.uninstall = true;
    else if (arg === '--probe-media' && argv[i + 1]) out.probeMedia = argv[++i];
    else if (arg === '--scan-capabilities') out.scanCapabilities = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

function buildEnhancedPath() {
  const sep = IS_WIN ? ';' : ':';
  const current = String(process.env.PATH || '').split(sep).filter(Boolean);
  const extras = IS_WIN
    ? [path.dirname(process.execPath)]
    : [
        path.dirname(process.execPath),
        '/opt/homebrew/bin',
        '/opt/homebrew/sbin',
        '/usr/local/bin',
        path.join(HOME_DIR, '.local', 'bin'),
        path.join(HOME_DIR, '.npm-global', 'bin'),
        path.join(HOME_DIR, '.bun', 'bin'),
        path.join(HOME_DIR, '.volta', 'bin'),
        '/usr/bin',
        '/bin',
        '/usr/sbin',
        '/sbin',
      ];
  return [...new Set([...current, ...extras])].join(sep);
}

const ENHANCED_PATH = buildEnhancedPath();
process.env.PATH = ENHANCED_PATH;

function xmlEscape(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function ensureConfigDir() {
  await fs.mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  if (!IS_WIN) {
    await fs.chmod(CONFIG_DIR, 0o700).catch(() => {});
  }
}

async function atomicWriteJson(filePath, data, mode = 0o644) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = \`\${filePath}.\${process.pid}.\${Date.now()}.tmp\`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2) + '\\n', { encoding: 'utf8', mode });
  if (!IS_WIN) await fs.chmod(tmp, mode).catch(() => {});
  await fs.rename(tmp, filePath);
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function writeStatus(statusObj) {
  try {
    await ensureConfigDir();
    await atomicWriteJson(STATUS_FILE, { ...statusObj, updatedAt: Date.now() }, 0o644);
  } catch {}
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch {
    return false;
  }
}

async function findCommand(bin) {
  try {
    const { stdout } = await execFileAsync(WHICH_BIN, [bin], {
      timeout: 4000,
      env: { ...process.env, PATH: ENHANCED_PATH },
    });
    const first = String(stdout || '').trim().split(/\\r?\\n/)[0];
    return first ? first.trim() : '';
  } catch {
    return '';
  }
}

async function commandExists(bin) {
  return Boolean(await findCommand(bin));
}

async function detectOllama(ollamaUrl) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(\`\${ollamaUrl}/api/tags\`, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return { available: false, models: [], visionModels: [] };
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    const visionRe = /(gemma4|gemma3|qwen3\\.6|qwen2\\.5vl|qwen2-vl|llama3\\.2-vision|llava|minicpm-v|pixtral|moondream|vision)/i;
    const visionModels = models.filter((m) => visionRe.test(m));
    return { available: true, models, visionModels };
  } catch {
    return { available: false, models: [], visionModels: [] };
  }
}

async function detectAside() {
  const bin =
    (await findCommand('aside')) ||
    (await (async () => {
      const cand = path.join(os.homedir(), '.local', 'bin', 'aside');
      try {
        await fs.access(cand);
        return cand;
      } catch {
        return '';
      }
    })());
  if (!bin) return { available: false, bin: '', profiles: [], hosts: [] };
  let profiles = [];
  let hosts = [];
  try {
    const { stdout } = await execFileAsync(bin, ['host', 'profiles', '--json'], { timeout: 6000 });
    const doc = JSON.parse(String(stdout || '{}'));
    if (Array.isArray(doc?.profiles)) {
      profiles = doc.profiles.slice(0, 12).map((p) => ({
        profileId: String(p.profileId || p.id || '').slice(0, 80),
        label: String(p.label || p.name || '').slice(0, 80),
        connected: Boolean(p.connected),
      }));
    }
  } catch {}
  try {
    const { stdout } = await execFileAsync(bin, ['host', 'list'], { timeout: 5000 });
    for (const line of String(stdout || '').split(/\\r?\\n/)) {
      const s = line.trim();
      if (!s || /^(DEFAULT|HOST|ID)[\\t\\s]/i.test(s)) continue;
      const clean = s.startsWith('*') ? s.slice(1).trim() : s;
      const parts = clean.split(/\\t+|\\s{2,}/).filter(Boolean);
      if (parts[0]) {
        hosts.push({
          id: parts[0].trim().slice(0, 80),
          name: (parts[1] || parts[0]).trim().slice(0, 60),
          status: (parts[2] || 'online').trim().toLowerCase().slice(0, 24),
        });
      }
    }
  } catch {}
  return { available: true, bin, profiles, hosts };
}

async function detectZeroDrive() {
  const bin = (await findCommand('zd')) || (await findCommand('zerodrive'));
  return Boolean(bin);
}

async function execShortOutput(bin, cliArgs, timeoutMs = 3000) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, cliArgs, {
      timeout: timeoutMs,
      maxBuffer: 512 * 1024,
      windowsHide: true,
      env: { ...process.env, PATH: ENHANCED_PATH },
    });
    return String(stdout || stderr || '').trim();
  } catch {
    return '';
  }
}

function dedupeCleanModels(list, limit = 40) {
  const out = [];
  const seen = new Set();
  for (const raw of list || []) {
    const s = String(raw || '').trim();
    if (!s || s.length > 120 || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

function parseVersionToken(text) {
  const m = String(text || '').match(/(\\d+\\.\\d+(?:\\.\\d+)?(?:-[a-zA-Z0-9._-]+)?)/);
  return m ? m[1] : '';
}

async function discoverCodexModels(codexBin) {
  if (!codexBin) return null;
  const versionRaw = await execShortOutput(codexBin, ['--version'], 3000);
  const version = parseVersionToken(versionRaw);
  let configuredModel = '';
  try {
    const toml = await fs.readFile(path.join(HOME_DIR, '.codex', 'config.toml'), 'utf8');
    const m = toml.match(/^\\s*model\\s*=\\s*["']([^"']+)["']/m);
    if (m && m[1]) configuredModel = m[1].trim();
  } catch {}

  const discovered = [];
  const discoveredVision = [];
  try {
    const cacheDoc = await readJsonSafe(path.join(HOME_DIR, '.codex', 'models_cache.json'));
    const rawModels = Array.isArray(cacheDoc?.models) ? cacheDoc.models : [];
    const listed = rawModels.filter((m) => m && typeof m.slug === 'string' && (!m.visibility || m.visibility === 'list'));
    const pool = listed.length ? listed : rawModels.filter((m) => m && typeof m.slug === 'string');
    pool.sort((a, b) => (Number(a.priority ?? 999) || 999) - (Number(b.priority ?? 999) || 999));
    for (const item of pool) {
      const slug = item.slug.trim();
      if (!slug) continue;
      discovered.push(slug);
      const mods = Array.isArray(item.input_modalities) ? item.input_modalities : null;
      if (!mods || mods.includes('image')) discoveredVision.push(slug);
    }
  } catch {}

  const models = dedupeCleanModels(['default', ...(configuredModel ? [configuredModel] : []), ...discovered], 40);
  const visionModels = dedupeCleanModels(
    ['default', ...(configuredModel ? [configuredModel] : []), ...(discoveredVision.length ? discoveredVision : discovered)],
    40
  );
  return {
    version,
    defaultModel: 'default',
    configuredModel,
    models,
    visionModels,
    source: discovered.length ? 'live_cli' : 'fallback',
  };
}

async function discoverClaudeModels(claudeBin) {
  if (!claudeBin) return null;
  const [versionRaw, helpRaw, settingsDoc] = await Promise.all([
    execShortOutput(claudeBin, ['--version'], 3000),
    execShortOutput(claudeBin, ['--help'], 3000),
    readJsonSafe(path.join(HOME_DIR, '.claude', 'settings.json')),
  ]);
  const version = parseVersionToken(versionRaw);
  const configuredModel = typeof settingsDoc?.model === 'string' ? settingsDoc.model.trim() : '';

  const parsedAliases = [];
  const modelLine = helpRaw.split(/\\r?\\n/).find((l) => /--model\\b/.test(l)) || '';
  for (const m of modelLine.matchAll(/'([a-z0-9._-]+)'/gi)) {
    if (m[1]) parsedAliases.push(m[1].trim());
  }
  const models = dedupeCleanModels(
    ['default', ...(configuredModel ? [configuredModel] : []), ...parsedAliases, 'fable', 'opus', 'sonnet', 'haiku'],
    20
  );
  return {
    version,
    defaultModel: 'default',
    configuredModel,
    models,
    visionModels: models,
    source: 'live_cli',
  };
}

async function discoverGeminiCliModels(geminiBin) {
  if (!geminiBin) return null;
  const [versionRaw, settingsDoc] = await Promise.all([
    execShortOutput(geminiBin, ['--version'], 3000),
    readJsonSafe(path.join(HOME_DIR, '.gemini', 'settings.json')),
  ]);
  const version = parseVersionToken(versionRaw);
  let configuredModel = '';
  if (typeof settingsDoc?.model === 'string') configuredModel = settingsDoc.model.trim();
  else if (typeof settingsDoc?.model?.name === 'string') configuredModel = settingsDoc.model.name.trim();

  const foundText = new Set();
  const foundImage = new Set();
  const excludeRe = /(super-duper|-base$|computer-use|live-preview|embedding|robotics|tts|audio|exp-|thinking-exp)/i;
  const slugRe = /\\b(?:auto-gemini-\\d+(?:\\.\\d+)?|gemini-\\d+(?:\\.\\d+)?-[a-z0-9._-]+)\\b/g;

  const scanFile = async (filePath) => {
    try {
      const st = await fs.stat(filePath);
      if (!st.isFile() || st.size > 24 * 1024 * 1024) return;
      const text = await fs.readFile(filePath, 'utf8');
      for (const m of text.matchAll(slugRe)) {
        const slug = m[0].replace(/[.,;:]+$/, '');
        if (slug.length > 48 || excludeRe.test(slug)) continue;
        if (/-image/i.test(slug)) foundImage.add(slug);
        else foundText.add(slug);
      }
    } catch {}
  };

  try {
    const realBin = await fs.realpath(geminiBin);
    await scanFile(realBin);
    const dir = path.dirname(realBin);
    for (const candidateDir of [dir, path.join(dir, 'bundle'), path.join(dir, '..', 'bundle')]) {
      try {
        const ents = await fs.readdir(candidateDir);
        for (const name of ents) {
          if (name.endsWith('.js') || name.endsWith('.mjs')) {
            await scanFile(path.join(candidateDir, name));
          }
        }
      } catch {}
    }
  } catch {}

  const scoreGemini = (slug) => {
    const vm = slug.match(/gemini-(\\d+(?:\\.\\d+)?)/);
    const ver = vm ? parseFloat(vm[1]) : 0;
    const isAuto = slug.startsWith('auto-') ? 100 : 0;
    const isPro = slug.includes('-pro') ? 3 : slug.includes('-flash-lite') ? 1 : slug.includes('-flash') ? 2 : 0;
    const isStable = slug.includes('preview') ? 0 : 0.5;
    return ver * 1000 + isAuto + isPro * 10 + isStable;
  };

  const sortedText = [...foundText].sort((a, b) => scoreGemini(b) - scoreGemini(a));
  const sortedImage = [...foundImage].sort((a, b) => scoreGemini(b) - scoreGemini(a));
  const models = dedupeCleanModels(['default', ...(configuredModel ? [configuredModel] : []), ...sortedText], 40);
  return {
    version,
    defaultModel: 'default',
    configuredModel,
    models,
    visionModels: models,
    imageModels: dedupeCleanModels(sortedImage, 20),
    source: sortedText.length ? 'live_cli' : 'fallback',
  };
}

async function scanCapabilities(ollamaUrl) {
  const [codexBin, claudeBin, geminiBin, ollama, aside, zerodrive, ffmpegBin, ffprobeBin, ytdlpBin] = await Promise.all([
    findCommand('codex'),
    findCommand('claude'),
    findCommand('gemini'),
    detectOllama(ollamaUrl),
    detectAside(),
    detectZeroDrive(),
    findCommand('ffmpeg'),
    findCommand('ffprobe'),
    findCommand('yt-dlp'),
  ]);
  const [codexModels, claudeModels, geminiModels] = await Promise.all([
    discoverCodexModels(codexBin),
    discoverClaudeModels(claudeBin),
    discoverGeminiCliModels(geminiBin),
  ]);
  const cliModels = {};
  if (codexModels) cliModels.codex = codexModels;
  if (claudeModels) cliModels.claude = claudeModels;
  if (geminiModels) cliModels.gemini_cli = geminiModels;
  if (ollama.available) {
    cliModels.ollama = {
      defaultModel: ollama.models[0] || '',
      models: dedupeCleanModels(ollama.models, 40),
      visionModels: dedupeCleanModels(ollama.visionModels, 20),
      source: 'ollama_local',
    };
  }
  return {
    codex: Boolean(codexBin),
    claude: Boolean(claudeBin),
    gemini_cli: Boolean(geminiBin),
    ollama: ollama.available,
    ollamaModels: ollama.models.slice(0, 20),
    ollamaVisionModels: ollama.visionModels.slice(0, 10),
    cliModels,
    aside: aside.available,
    asideProfiles: aside.profiles,
    asideHosts: aside.hosts,
    zerodrive,
    ffmpeg: Boolean(ffmpegBin),
    ffprobe: Boolean(ffprobeBin),
    ytdlp: Boolean(ytdlpBin),
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    bridgeVersion: BRIDGE_VERSION,
    menuBarVersion: MENU_BAR_VERSION,
  };
}

function detectedLabels(capabilities) {
  return Object.entries({
    'Aside Browser (AI Studio Watch+Listen)': capabilities.aside,
    'Codex CLI': capabilities.codex,
    'Claude Code CLI': capabilities.claude,
    'Gemini CLI': capabilities.gemini_cli,
    'Ollama': capabilities.ollama,
    'Ollama Vision': Boolean(capabilities.ollamaVisionModels && capabilities.ollamaVisionModels.length),
    'ZeroDrive CLI': capabilities.zerodrive,
    'ffmpeg': capabilities.ffmpeg,
    'ffprobe': capabilities.ffprobe,
    'yt-dlp': capabilities.ytdlp,
  })
    .filter(([, ok]) => ok)
    .map(([name]) => name);
}

function runCliWithStdin(bin, cliArgs, inputText, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const useStdin = inputText !== null && inputText !== undefined;
    const child = spawn(bin, cliArgs, {
      stdio: [useStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, PATH: ENHANCED_PATH },
    });

    const maxBytes = 8 * 1024 * 1024;
    let outLen = 0;
    let errLen = 0;
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;

    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(val);
    };

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
      }, 1500).unref?.();
      finish(reject, new Error(\`\${bin} timed out after \${Math.round(timeoutMs / 1000)}s\`));
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (outLen < maxBytes) {
        stdoutChunks.push(chunk);
        outLen += chunk.length;
      }
    });
    child.stderr?.on('data', (chunk) => {
      if (errLen < maxBytes) {
        stderrChunks.push(chunk);
        errLen += chunk.length;
      }
    });

    child.on('error', (err) => {
      finish(reject, new Error(String(err?.message || 'CLI execution failed').slice(0, 600)));
    });

    child.on('close', (code) => {
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      if (code !== 0) {
        const detail = (stderr || stdout || \`\${bin} exited with code \${code}\`).trim();
        finish(reject, new Error(detail.slice(0, 600)));
        return;
      }
      finish(resolve, stdout.trim());
    });

    if (useStdin && child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(String(inputText));
    }
  });
}

async function executeZeroDriveUpload(job, capabilities) {
  const started = Date.now();
  if (!capabilities.zerodrive) {
    throw new Error('ZeroDrive CLI (zd) not found on this machine.');
  }
  const zdBin = (await findCommand('zd')) || (await findCommand('zerodrive'));
  const localPath = String(job?.payload?.localPath || '').trim();
  const vaultPath = String(job?.payload?.vaultPath || '').trim().replace(/^vault:/, '');
  if (!localPath || !vaultPath || vaultPath.includes('..') || vaultPath.startsWith('/')) {
    throw new Error('Invalid localPath or vaultPath for ZeroDrive upload.');
  }
  const resolved = path.resolve(localPath);
  const stat = await fs.stat(resolved);
  if (!stat.isFile()) {
    throw new Error('Target ZeroDrive upload path is not a file.');
  }
  const { stdout, stderr } = await execFileAsync(
    zdBin,
    ['--no-color', 'cp', resolved, \`vault:\${vaultPath}\`],
    { timeout: 120000, maxBuffer: 2 * 1024 * 1024, env: { ...process.env, PATH: ENHANCED_PATH } }
  );
  const combined = \`\${stdout || ''}\\n\${stderr || ''}\`.trim();
  if (combined.includes('secret_access_key not found') || combined.includes('CRITICAL:')) {
    throw new Error(combined.slice(0, 300));
  }
  return {
    text: \`Uploaded \${path.basename(resolved)} to vault:\${vaultPath}\`,
    engine: 'bridge:zerodrive',
    latencyMs: Date.now() - started,
    data: { vaultPath: \`vault:\${vaultPath}\`, fileSize: stat.size },
  };
}

function buildDeterministicAiStudioReplScript({
  modelSlug,
  videoFetchUrl,
  videoFilename,
  promptText,
  enableAgenticVideo,
  videoFps,
}) {
  const safeModel = String(modelSlug || 'gemini-4-neon').trim() || 'gemini-4-neon';
  const targetUrl =
    safeModel === 'latest' || safeModel === 'auto'
      ? 'https://aistudio.google.com/prompts/new_chat?model=gemini-4-neon'
      : \`https://aistudio.google.com/prompts/new_chat?model=\${encodeURIComponent(safeModel)}\`;

  return \`
const TARGET_URL = \${JSON.stringify(targetUrl)};
const VIDEO_URL = \${JSON.stringify(videoFetchUrl || '')};
const VIDEO_NAME = \${JSON.stringify(videoFilename || 'video.mp4')};
const PROMPT_TEXT = \${JSON.stringify(promptText || '')};
const ENABLE_AGENTIC = \${JSON.stringify(enableAgenticVideo !== false)};
const VIDEO_FPS = \${JSON.stringify(videoFps ? String(videoFps) : '')};

let tabOpened = null;
try {
  tabOpened = await openTab(TARGET_URL);
  await sleep(3000);

  const curUrl = String(page.url() || '');
  if (curUrl.includes('accounts.google.com') || curUrl.includes('ServiceLogin') || curUrl.includes('challenge')) {
    throw new Error('LOGIN_OR_VERIFICATION_REQUIRED: Sign in to aistudio.google.com in your Aside browser profile and retry.');
  }

  // Dismiss guided tour modal if present
  const closeTour = page.locator('button[aria-label="Close guided tour"]');
  if (await closeTour.count().catch(() => 0)) {
    await closeTour.first().click().catch(() => {});
    await sleep(300);
  }

  // Stage and upload video file inside REPL session dir (pwd)
  if (VIDEO_URL) {
    const vRes = await fetch(VIDEO_URL);
    if (!vRes.ok) throw new Error('Failed fetching video for Aside upload: HTTP ' + vRes.status);
    const vBuf = Buffer.from(await vRes.arrayBuffer());
    const localIn = path.join(pwd, VIDEO_NAME);
    await fs.writeFile(localIn, vBuf);

    const fileInput = page.locator('input[type="file"].file-input').first();
    await fileInput.setInputFiles(localIn);

    // Wait for upload + media processing until "Edit video options" becomes enabled
    const editBtn = page.getByRole('button', { name: /edit video options/i }).first();
    let ready = false;
    for (let i = 0; i < 65; i++) {
      const cnt = await editBtn.count().catch(() => 0);
      if (cnt > 0) {
        const dis = await editBtn.isDisabled().catch(() => true);
        if (!dis) {
          ready = true;
          break;
        }
      }
      await sleep(1000);
    }
    if (!ready) {
      throw new Error('Timed out waiting for Google AI Studio to finish processing uploaded video.');
    }

    // Open Video settings and tick ON "Agentic video understanding"
    if (ENABLE_AGENTIC || VIDEO_FPS) {
      await editBtn.click();
      await sleep(900);
      if (ENABLE_AGENTIC) {
        await page.evaluate(() => {
          const sw = document.querySelector('button[role="switch"][aria-label="Agentic video understanding"]');
          if (sw && sw.getAttribute('aria-checked') !== 'true') sw.click();
        });
        await sleep(400);
      } else if (VIDEO_FPS) {
        const fpsBox = page.getByRole('textbox', { name: /fps/i }).first();
        if (await fpsBox.count().catch(() => 0)) {
          await fpsBox.fill(VIDEO_FPS).catch(() => {});
        }
      }
      const saveBtn = page.getByRole('button', { name: /^save$/i }).first();
      if (await saveBtn.count().catch(() => 0)) {
        await saveBtn.click();
        await sleep(700);
      }
    }
  }

  // Turn off Google Search grounding so model focuses strictly on uploaded video + prompt
  const rmGrounding = page.getByRole('button', { name: /remove grounding with google search/i }).first();
  if (await rmGrounding.count().catch(() => 0)) {
    await rmGrounding.click().catch(() => {});
    await sleep(250);
  }

  const promptBox = page.getByRole('textbox', { name: /enter a prompt/i }).first();
  await promptBox.fill(PROMPT_TEXT);
  await sleep(350);

  const runBtn = page.locator('button.ctrl-enter-submits').first();
  await runBtn.click();

  await sleep(3000);
  let answer = '';
  for (let sec = 0; sec < 110; sec++) {
    const st = await page.evaluate(() => {
      const rb = document.querySelector('button.ctrl-enter-submits');
      const rbTxt = (rb?.innerText || '').trim().toLowerCase();
      const running = rbTxt.includes('stop') || Boolean(document.querySelector('button[aria-label="Stop"]'));
      const turns = Array.from(document.querySelectorAll('ms-chat-turn'));
      const modelTurns = turns.filter((t) => t.querySelector('[data-turn-role="Model"], .model-prompt-container'));
      const lastModel = modelTurns[modelTurns.length - 1] || (turns.length >= 2 ? turns[turns.length - 1] : null);
      let txt = '';
      if (lastModel) {
        const nodes = Array.from(lastModel.querySelectorAll('ms-cmark-node')).filter(
          (el) => !el.closest('ms-thought-chunk, .thought-container, mat-expansion-panel') && !el.parentElement?.closest('ms-cmark-node')
        );
        txt = nodes.map((el) => (el.innerText || '').trim()).filter(Boolean).join(String.fromCharCode(10)).trim();
      }
      return { running, txt };
    });
    if (!st.running && st.txt && st.txt.length > 5) {
      answer = st.txt;
      break;
    }
    await sleep(1000);
  }
  if (!answer) {
    throw new Error('Google AI Studio did not return a model response before timeout.');
  }
  console.log('OUTLIER_ASIDE_OUT_START' + JSON.stringify({ ok: true, text: answer, model: \${JSON.stringify(safeModel)}, agenticVideo: ENABLE_AGENTIC }) + 'OUTLIER_ASIDE_OUT_END');
} finally {
  if (tabOpened) {
    await closeTab(tabOpened).catch(() => {});
  }
}
\`;
}

function serveOneShotLoopbackFile(filePath) {
  return new Promise((resolve, reject) => {
    const token = crypto.randomBytes(16).toString('hex');
    const urlPath = \`/\${token}.mp4\`;
    const srv = http.createServer(async (req, res) => {
      if (req.url !== urlPath) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      try {
        const buf = await fs.readFile(filePath);
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': String(buf.length) });
        res.end(buf);
      } catch {
        res.statusCode = 500;
        res.end('read error');
      }
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        url: \`http://127.0.0.1:\${port}\${urlPath}\`,
        close: () => new Promise((r) => srv.close(() => r())),
      });
    });
  });
}

function runMediaTool(bin, cliArgs, timeoutMs = 2400) {
  return new Promise((resolve) => {
    const child = spawn(bin, cliArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...process.env, PATH: ENHANCED_PATH },
    });
    const maxBytes = 2 * 1024 * 1024;
    let outLen = 0;
    let errLen = 0;
    const outChunks = [];
    const errChunks = [];
    let timedOut = false;
    let settled = false;

    const done = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code: typeof code === 'number' ? code : -1,
        timedOut,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
      setTimeout(() => done(-1), 80).unref?.();
    }, timeoutMs);

    child.stdout?.on('data', (c) => {
      if (outLen < maxBytes) { outChunks.push(c); outLen += c.length; }
    });
    child.stderr?.on('data', (c) => {
      if (errLen < maxBytes) { errChunks.push(c); errLen += c.length; }
    });
    child.on('error', () => done(-1));
    child.on('close', (code) => done(code));
  });
}

function parseMediaFps(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '0/0') return null;
  if (s.includes('/')) {
    const [num, den] = s.split('/').map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 100) / 100;
    }
    return null;
  }
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

async function collectBridgeMediaTelemetry(videoPath, capabilities = null) {
  if (!videoPath) return null;
  try {
    await fs.access(videoPath);
  } catch {
    return null;
  }

  const t0 = Date.now();
  const [ffprobeBin, ffmpegBin] = await Promise.all([
    capabilities && capabilities.ffprobe === false ? Promise.resolve('') : findCommand('ffprobe'),
    capabilities && capabilities.ffmpeg === false ? Promise.resolve('') : findCommand('ffmpeg'),
  ]);
  if (!ffprobeBin && !ffmpegBin) return null;

  const round2 = (n) => Math.round(n * 100) / 100;
  let durationSec = null;
  let hasAudio = false;
  let resolution = '';
  let fps = null;
  let videoCodec = '';
  let audioCodec = '';
  let fileSizeBytes = null;

  try {
    const st = await fs.stat(videoPath);
    if (st.isFile()) fileSizeBytes = st.size;
  } catch {}

  if (ffprobeBin) {
    const probe = await runMediaTool(
      ffprobeBin,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', videoPath],
      1100
    );
    if (probe.stdout) {
      try {
        const parsed = JSON.parse(probe.stdout);
        const fmt = parsed?.format || {};
        const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
        const vStream = streams.find((s) => s?.codec_type === 'video') || null;
        const aStream = streams.find((s) => s?.codec_type === 'audio') || null;
        const rawDur = Number(fmt.duration || vStream?.duration || aStream?.duration || 0);
        if (Number.isFinite(rawDur) && rawDur > 0) durationSec = round2(rawDur);
        hasAudio = Boolean(aStream);
        if (vStream) {
          if (vStream.width && vStream.height) resolution = \`\${vStream.width}x\${vStream.height}\`;
          fps = parseMediaFps(vStream.avg_frame_rate || vStream.r_frame_rate);
          videoCodec = String(vStream.codec_name || '');
        }
        if (aStream) {
          audioCodec = String(aStream.codec_name || '');
        }
      } catch {}
    }
  }

  let integratedLufs = null;
  let loudnessRangeLu = null;
  let truePeakDbfs = null;
  let silenceGaps = [];
  let sceneCutTimestamps = [];

  const remainingBudget = Math.max(800, 2600 - (Date.now() - t0));
  if (ffmpegBin && remainingBudget > 300) {
    const audioTask = hasAudio || !ffprobeBin
      ? runMediaTool(
          ffmpegBin,
          [
            '-hide_banner',
            '-nostats',
            '-i', videoPath,
            '-t', '120',
            '-vn',
            '-af', 'silencedetect=noise=-35dB:d=0.6,ebur128=peak=true',
            '-f', 'null',
            '-',
          ],
          remainingBudget
        )
      : Promise.resolve(null);

    const sceneTask = runMediaTool(
      ffmpegBin,
      [
        '-hide_banner',
        '-nostats',
        '-threads', '0',
        '-i', videoPath,
        '-t', '120',
        '-an',
        '-vf', "fps=4,scale=240:-2,select='gt(scene,0.28)',showinfo",
        '-f', 'null',
        '-',
      ],
      remainingBudget
    );

    const [audioRes, sceneRes] = await Promise.all([audioTask, sceneTask]);

    if (audioRes && audioRes.stderr) {
      const errTxt = audioRes.stderr;
      if (!ffprobeBin && /Audio:/i.test(errTxt)) hasAudio = true;
      if (durationSec === null) {
        const dm = errTxt.match(/Duration:\\s*(\\d+):(\\d+):(\\d+(?:\\.\\d+)?)/);
        if (dm) {
          const secs = Number(dm[1]) * 3600 + Number(dm[2]) * 60 + Number(dm[3]);
          if (Number.isFinite(secs) && secs > 0) durationSec = round2(secs);
        }
      }
      const sumIdx = errTxt.lastIndexOf('Summary:');
      const summaryBlock = sumIdx >= 0 ? errTxt.slice(sumIdx) : errTxt;
      const lufsMatches = [...summaryBlock.matchAll(/\\bI:\\s*(-?\\d+(?:\\.\\d+)?)\\s*LUFS/gi)];
      if (lufsMatches.length) {
        const val = Number(lufsMatches[lufsMatches.length - 1][1]);
        if (Number.isFinite(val) && val > -69.5) integratedLufs = round2(val);
      }
      const lraMatch = summaryBlock.match(/\\bLRA:\\s*(-?\\d+(?:\\.\\d+)?)\\s*LU\\b/i);
      if (lraMatch && Number.isFinite(Number(lraMatch[1]))) {
        loudnessRangeLu = round2(Number(lraMatch[1]));
      }
      const peakMatch = summaryBlock.match(/True peak:[\\s\\S]{0,80}?Peak:\\s*(-?\\d+(?:\\.\\d+)?)\\s*dBFS/i);
      if (peakMatch && Number.isFinite(Number(peakMatch[1]))) {
        truePeakDbfs = round2(Number(peakMatch[1]));
      }

      const gaps = [];
      let pendingStart = null;
      for (const line of errTxt.split(/\\r?\\n/)) {
        const sm = line.match(/silence_start:\\s*(-?\\d+(?:\\.\\d+)?)/i);
        if (sm) {
          const stVal = Math.max(0, Number(sm[1]));
          if (Number.isFinite(stVal)) pendingStart = stVal;
          continue;
        }
        const em = line.match(/silence_end:\\s*(-?\\d+(?:\\.\\d+)?)(?:\\s*\\|\\s*silence_duration:\\s*(-?\\d+(?:\\.\\d+)?))?/i);
        if (em) {
          const endVal = Math.max(0, Number(em[1]));
          const durVal = em[2] !== undefined ? Number(em[2]) : pendingStart !== null ? Math.max(0, endVal - pendingStart) : 0;
          const startVal = pendingStart !== null ? pendingStart : Math.max(0, endVal - durVal);
          if (Number.isFinite(endVal) && Number.isFinite(durVal) && durVal >= 0.55) {
            gaps.push({
              start: round2(startVal),
              end: round2(endVal),
              duration: round2(durVal),
            });
          }
          pendingStart = null;
        }
      }
      if (pendingStart !== null && durationSec !== null && durationSec - pendingStart >= 0.6) {
        gaps.push({
          start: round2(pendingStart),
          end: round2(durationSec),
          duration: round2(durationSec - pendingStart),
        });
      }
      silenceGaps = gaps.slice(0, 30);
    }

    if (sceneRes && sceneRes.stderr) {
      const rawCuts = [];
      for (const line of sceneRes.stderr.split(/\\r?\\n/)) {
        if (!line.includes('Parsed_showinfo') && !line.includes('showinfo')) continue;
        const pm = line.match(/pts_time:\\s*(\\d+(?:\\.\\d+)?)/);
        if (!pm) continue;
        const ts = Number(pm[1]);
        if (!Number.isFinite(ts) || ts <= 0.15) continue;
        if (!rawCuts.length || ts - rawCuts[rawCuts.length - 1] >= 0.35) {
          rawCuts.push(round2(ts));
        }
      }
      sceneCutTimestamps = rawCuts.slice(0, 60);
    }
  }

  const effectiveDuration = durationSec && durationSec > 0 ? durationSec : null;
  const analyzedDuration = effectiveDuration ? Math.min(effectiveDuration, 120) : null;
  const sceneCutCount = sceneCutTimestamps.length;
  const cutsPer10s = analyzedDuration ? round2((sceneCutCount / analyzedDuration) * 10) : 0;

  let longestStaticStretchSec = effectiveDuration ? round2(effectiveDuration) : null;
  if (analyzedDuration && sceneCutTimestamps.length) {
    const anchors = [0, ...sceneCutTimestamps.filter((t) => t > 0 && t < analyzedDuration), analyzedDuration];
    let maxStretch = 0;
    for (let i = 1; i < anchors.length; i++) {
      const diff = anchors[i] - anchors[i - 1];
      if (diff > maxStretch) maxStretch = diff;
    }
    longestStaticStretchSec = round2(maxStretch);
  }

  const visualPaceBand =
    cutsPer10s >= 4.0 ? 'rapid' : cutsPer10s >= 2.0 ? 'dynamic' : cutsPer10s >= 0.8 ? 'steady' : 'static';
  const audioEnergyBand = !hasAudio
    ? 'silent'
    : integratedLufs === null
      ? 'unknown'
      : integratedLufs >= -12
        ? 'punchy'
        : integratedLufs >= -18
          ? 'balanced'
          : integratedLufs >= -26
            ? 'moderate'
            : 'quiet';
  const totalSilenceSec = round2(silenceGaps.reduce((sum, g) => sum + (Number(g.duration) || 0), 0));

  return {
    available: true,
    source: 'bridge_ffmpeg',
    elapsedMs: Date.now() - t0,
    durationSec: effectiveDuration,
    hasAudio,
    resolution,
    fps,
    videoCodec,
    audioCodec,
    fileSizeBytes,
    integratedLufs,
    loudnessRangeLu,
    truePeakDbfs,
    audioEnergyBand,
    cutsPer10s,
    sceneCutCount,
    sceneCutTimestamps,
    longestStaticStretchSec,
    visualPaceBand,
    silenceGaps,
    audioDipCount: silenceGaps.length,
    totalSilenceSec,
    audioDips: silenceGaps.map((g) => ({
      startSec: g.start,
      endSec: g.end,
      durationSec: g.duration,
      label: \`Silence / dead air (\${g.start.toFixed(1)}s–\${g.end.toFixed(1)}s)\`,
    })),
  };
}

const extractBridgeMediaTelemetry = collectBridgeMediaTelemetry;

function sanitizeCookiesBrowser(raw) {
  const b = String(raw || '').trim().toLowerCase();
  return /^(chrome|chromium|brave|safari|firefox|edge|opera|vivaldi|arc)$/.test(b) ? b : '';
}

function isLikelyHtmlOrInvalidMediaBuffer(buf, contentType = '') {
  const ct = String(contentType || '').toLowerCase();
  if (
    ct.includes('text/html') ||
    ct.includes('application/xhtml') ||
    ct.includes('application/json') ||
    ct.startsWith('text/')
  ) {
    return true;
  }
  if (!buf || buf.length < 1024) return true;
  const head = buf.subarray(0, Math.min(256, buf.length)).toString('utf8').trim().toLowerCase();
  if (
    head.startsWith('<!doctype') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body') ||
    head.startsWith('<?xml') ||
    head.startsWith('{"') ||
    head.includes('<html')
  ) {
    return true;
  }
  return false;
}

async function verifyDownloadedMp4File(filePath) {
  try {
    const st = await fs.stat(filePath);
    if (!st.isFile() || st.size < 1024) return false;
    const fh = await fs.open(filePath, 'r');
    try {
      const sample = Buffer.alloc(Math.min(256, st.size));
      await fh.read(sample, 0, sample.length, 0);
      return !isLikelyHtmlOrInvalidMediaBuffer(Buffer.concat([sample, Buffer.alloc(Math.max(0, 1024 - sample.length))]), '');
    } finally {
      await fh.close().catch(() => {});
    }
  } catch {
    return false;
  }
}

async function cleanupTempVideoFiles(filePath) {
  if (!filePath) return;
  await Promise.all([
    fs.unlink(filePath).catch(() => {}),
    fs.unlink(\`\${filePath}.part\`).catch(() => {}),
    fs.unlink(\`\${filePath}.ytdl\`).catch(() => {}),
  ]);
}

async function downloadVideoWithYtDlp(sourceUrl, { cookiesBrowser = '', timeoutMs = 45000 } = {}) {
  const cleanUrl = String(sourceUrl || '').trim();
  if (!cleanUrl || !/^https?:\\/\\//i.test(cleanUrl)) {
    throw new Error('Invalid sourceUrl for yt-dlp download.');
  }
  const ytdlpBin = await findCommand('yt-dlp');
  if (!ytdlpBin) {
    throw new Error('yt-dlp CLI not found on this machine (install via: brew install yt-dlp).');
  }
  const tmpOut = path.join(
    os.tmpdir(),
    \`outlier-aside-ytdlp-\${Date.now()}-\${crypto.randomBytes(3).toString('hex')}.mp4\`
  );
  const baseArgs = [
    '-f', 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b',
    '--merge-output-format', 'mp4',
    '--no-playlist',
    '--no-warnings',
    '-o', tmpOut,
    cleanUrl,
  ];
  const runOnce = async (extraArgs = []) => {
    await execFileAsync(ytdlpBin, [...extraArgs, ...baseArgs], {
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, PATH: ENHANCED_PATH },
    });
    const ok = await verifyDownloadedMp4File(tmpOut);
    if (!ok) {
      throw new Error('yt-dlp did not produce a valid MP4 file.');
    }
  };

  try {
    await runOnce([]);
    return { filePath: tmpOut, usedCookiesBrowser: '' };
  } catch (firstErr) {
    const safeBrowser = sanitizeCookiesBrowser(cookiesBrowser);
    await cleanupTempVideoFiles(tmpOut);
    if (safeBrowser) {
      try {
        await runOnce(['--cookies-from-browser', safeBrowser]);
        return { filePath: tmpOut, usedCookiesBrowser: safeBrowser };
      } catch (retryErr) {
        await cleanupTempVideoFiles(tmpOut);
        const detail = String(retryErr?.stderr || retryErr?.message || firstErr?.stderr || firstErr?.message || 'yt-dlp download failed').trim();
        throw new Error(\`yt-dlp download failed (including --cookies-from-browser \${safeBrowser}): \${detail.slice(0, 220)}\`);
      }
    }
    const detail = String(firstErr?.stderr || firstErr?.message || 'yt-dlp download failed').trim();
    throw new Error(\`yt-dlp download failed: \${detail.slice(0, 220)}\`);
  }
}

async function executeAsideJob(job, capabilities, conn = {}) {
  const started = Date.now();
  const asideInfo = await detectAside();
  if (!asideInfo.available || !asideInfo.bin) {
    throw new Error('Aside CLI not found on this machine. Install Aside CLI to route aistudio.google.com Watch+Listen.');
  }
  const p = job?.payload && typeof job.payload === 'object' ? job.payload : {};
  let videoPath = String(p.videoPath || '').trim();
  let videoFetchUrl = String(p.videoDownloadUrl || '').trim();
  const sourceUrl = String(p.sourceUrl || '').trim();
  const cookiesBrowser = sanitizeCookiesBrowser(p.cookiesBrowser || '');
  const requireVideo = Boolean(p.requireVideo);
  let tempVideo = '';
  let loopbackSrv = null;
  let mediaSource = '';
  let downloadFailureReason = '';
  const deviceLabel = os.hostname() || 'Local Machine';

  try {
    if (videoPath) {
      try {
        await fs.access(videoPath);
        mediaSource = 'local_path';
      } catch {
        videoPath = '';
      }
    }
    // 1) Download remote video URL (Outlier Lab cloud media, ZeroDrive presigned URL, or direct CDN MP4)
    //    Validate content-type & payload so expired CDN HTML/JSON pages cleanly fall through to yt-dlp.
    if (!videoPath && videoFetchUrl && /^https?:\\/\\//i.test(videoFetchUrl) && !videoFetchUrl.startsWith('http://127.0.0.1:')) {
      const isOwnServer = Boolean(conn?.server && conn?.token && videoFetchUrl.startsWith(conn.server));
      try {
        const dlRes = await fetch(videoFetchUrl, {
          headers: isOwnServer ? authHeaders(conn.token) : {},
          redirect: 'follow',
          signal: AbortSignal.timeout(30000),
        });
        if (!dlRes.ok) {
          downloadFailureReason = \`HTTP \${dlRes.status} from video URL\`;
          if (isOwnServer) throw new Error(\`Failed downloading cloud video media (HTTP \${dlRes.status})\`);
          videoFetchUrl = '';
        } else {
          const contentLen = Number(dlRes.headers.get('content-length') || 0);
          const contentType = String(dlRes.headers.get('content-type') || '');
          if (contentLen > 250 * 1024 * 1024) {
            downloadFailureReason = 'Remote video exceeded 250MB limit';
            videoFetchUrl = '';
          } else {
            const buf = Buffer.from(await dlRes.arrayBuffer());
            if (isLikelyHtmlOrInvalidMediaBuffer(buf, contentType)) {
              downloadFailureReason = \`Direct video URL returned non-video payload (\${contentType || 'HTML/empty'})\`;
              if (isOwnServer) throw new Error(downloadFailureReason);
              videoFetchUrl = '';
            } else {
              tempVideo = path.join(os.tmpdir(), \`outlier-aside-media-\${Date.now()}-\${crypto.randomBytes(3).toString('hex')}.mp4\`);
              await fs.writeFile(tempVideo, buf);
              videoPath = tempVideo;
              videoFetchUrl = '';
              mediaSource = 'direct_url';
            }
          }
        }
      } catch (dlErr) {
        if (isOwnServer) throw dlErr;
        downloadFailureReason = String(dlErr?.message || 'Direct video URL download failed').slice(0, 220);
        videoFetchUrl = '';
      }
    }

    // 2) Fallback: Download full-audio MP4 directly from public Instagram Reel / TikTok / YouTube Short URL via yt-dlp
    if (!videoPath && sourceUrl && /^https?:\\/\\//i.test(sourceUrl)) {
      try {
        const ytRes = await downloadVideoWithYtDlp(sourceUrl, {
          cookiesBrowser,
          timeoutMs: 45000,
        });
        tempVideo = ytRes.filePath;
        videoPath = ytRes.filePath;
        videoFetchUrl = '';
        mediaSource = ytRes.usedCookiesBrowser ? \`yt-dlp:\${ytRes.usedCookiesBrowser}\` : 'yt-dlp';
      } catch (ytErr) {
        const ytMsg = String(ytErr?.message || 'yt-dlp download failed').slice(0, 240);
        downloadFailureReason = downloadFailureReason ? \`\${downloadFailureReason}; \${ytMsg}\` : ytMsg;
      }
    }

    if (requireVideo && !videoPath && !videoFetchUrl) {
      throw new Error(
        \`Watch+Listen could not download a playable MP4\${downloadFailureReason ? ': ' + downloadFailureReason : ''}.\`
      );
    }

    if (!videoFetchUrl && videoPath) {
      loopbackSrv = await serveOneShotLoopbackFile(videoPath);
      videoFetchUrl = loopbackSrv.url;
    }

    const asideHost = String(p.asideHost || '').trim();
    const asideProfile = String(p.asideProfile || '').trim();
    const aiModel = String(p.aiStudioModel || job.model || 'gemini-4-neon').trim() || 'gemini-4-neon';
    const enableAgentic = p.agenticVideoUnderstanding !== false;
    const systemText = String(job.system || p.system || '').trim();
    const rawPromptText = String(job.prompt || p.prompt || 'Confirm Google AI Studio is online in under 10 words.').trim();
    const promptText = systemText
      ? \`SYSTEM INSTRUCTIONS:\\n\${systemText}\\n\\nUSER REQUEST:\\n\${rawPromptText}\`
      : rawPromptText;
    const hasVideo = Boolean(videoFetchUrl || videoPath);
    const safeVideoFilename = (videoPath ? path.basename(videoPath) : 'video.mp4').replace(/[^a-zA-Z0-9._-]+/g, '_') || 'video.mp4';

    // Run fast (<3s) objective ffprobe/ffmpeg telemetry concurrently with Aside Watch+Listen (zero added wall time!)
    const telemetryPromise =
      hasVideo && videoPath
        ? extractBridgeMediaTelemetry(videoPath, capabilities).catch(() => null)
        : Promise.resolve(null);

    // Path A (Primary): Deterministic battle-tested Aside REPL script (Gemini 4 Neon + Agentic video understanding)
    const replScript = buildDeterministicAiStudioReplScript({
      modelSlug: aiModel,
      videoFetchUrl,
      videoFilename: safeVideoFilename,
      promptText,
      enableAgenticVideo: enableAgentic,
      videoFps: p.videoFps || '',
    });

    const replArgs = ['repl'];
    if (asideHost && asideHost !== 'auto' && asideHost !== 'default') {
      replArgs.push('--host', asideHost);
    }
    if (asideProfile) {
      replArgs.push('--profile', asideProfile);
    }
    replArgs.push('--file', '-');

    try {
      const replOut = await runCliWithStdin(asideInfo.bin, replArgs, replScript, 150000);
      const m = replOut.match(/OUTLIER_ASIDE_OUT_START([\\s\\S]*?)OUTLIER_ASIDE_OUT_END/);
      if (m) {
        const parsed = JSON.parse(m[1]);
        if (parsed && parsed.ok && parsed.text) {
          const mediaTelemetry = await telemetryPromise;
          const listenedAudio = hasVideo && (mediaTelemetry ? Boolean(mediaTelemetry.hasAudio) : true);
          return {
            text: String(parsed.text).trim(),
            engine: \`bridge:aside_gemini (\${aiModel} · deterministic-repl on \${deviceLabel})\`,
            latencyMs: Date.now() - started,
            data: {
              watchedVideo: hasVideo,
              listenedAudio,
              agenticVideo: hasVideo && enableAgentic,
              mediaSource,
              transport: 'aside_repl_deterministic',
              deviceName: deviceLabel,
              asideHost: asideHost || 'local',
              asideProfile,
              aiStudioModel: aiModel,
              ...(mediaTelemetry ? { mediaTelemetry } : {}),
            },
          };
        }
      }
      throw new Error('Deterministic REPL returned no structured marker.');
    } catch (replErr) {
      const msg = String(replErr?.message || '');
      if (msg.includes('LOGIN_OR_VERIFICATION_REQUIRED')) {
        throw replErr;
      }
      // Path B (Automatic resilient fallback if Google AI Studio tweaks DOM): aside exec
      if (!videoPath && videoFetchUrl && /^https?:\\/\\//i.test(videoFetchUrl) && !videoFetchUrl.startsWith('http://127.0.0.1:')) {
        const res = await fetch(videoFetchUrl);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (!isLikelyHtmlOrInvalidMediaBuffer(buf, res.headers.get('content-type') || '')) {
            tempVideo = path.join(os.tmpdir(), \`outlier-aside-\${Date.now()}.mp4\`);
            await fs.writeFile(tempVideo, buf);
            videoPath = tempVideo;
          }
        }
      }
      const instruction =
        String(p.instruction || '').trim() ||
        (videoPath
          ? \`Open https://aistudio.google.com/prompts/new_chat?model=\${aiModel}, upload \${videoPath}, open Edit video options and tick ON Agentic video understanding, click Save, send this prompt and return ONLY the raw JSON response: \${promptText}\`
          : \`Open https://aistudio.google.com/prompts/new_chat?model=\${aiModel}, send this prompt and return the reply: \${promptText}\`);

      const execArgs = [];
      if (asideHost && asideHost !== 'auto' && asideHost !== 'default') execArgs.push('--host', asideHost);
      if (asideProfile) execArgs.push('--profile', asideProfile);
      execArgs.push('exec', '--json', '--permission', 'full-access', '--timeout', '240s', instruction);
      const { stdout, stderr } = await execFileAsync(asideInfo.bin, execArgs, {
        timeout: 265000,
        maxBuffer: 12 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, PATH: ENHANCED_PATH },
      });
      const mediaTelemetry = (await telemetryPromise) || (hasVideo && videoPath ? await extractBridgeMediaTelemetry(videoPath, capabilities).catch(() => null) : null);
      const listenedAudio = hasVideo && (mediaTelemetry ? Boolean(mediaTelemetry.hasAudio) : true);
      return {
        text: String(stdout || stderr || '').trim(),
        engine: \`bridge:aside_gemini (\${aiModel} · exec-fallback on \${deviceLabel})\`,
        latencyMs: Date.now() - started,
        data: {
          watchedVideo: hasVideo,
          listenedAudio,
          agenticVideo: hasVideo && enableAgentic,
          mediaSource,
          transport: 'aside_exec_fallback',
          replFallbackReason: msg.slice(0, 180),
          deviceName: deviceLabel,
          asideHost: asideHost || 'local',
          asideProfile,
          aiStudioModel: aiModel,
          ...(mediaTelemetry ? { mediaTelemetry } : {}),
        },
      };
    }
  } finally {
    if (loopbackSrv) await loopbackSrv.close().catch(() => {});
    if (tempVideo) await cleanupTempVideoFiles(tempVideo);
  }
}

async function executeJob(job, capabilities, ollamaUrl, conn = {}) {
  if (job?.jobType === 'zerodrive_upload') {
    return executeZeroDriveUpload(job, capabilities);
  }
  if (job?.jobType === 'aside_video_analyze' || job?.provider === 'bridge:aside_gemini') {
    return executeAsideJob(job, capabilities, conn);
  }

  const started = Date.now();
  const provider = String(job.provider || 'bridge:codex');
  const prompt = String(job.prompt || '');
  const system = String(job.system || '');
  const model = String(job.model || '').trim();
  const explicitModel =
    model && model !== 'default' && model !== 'auto' && /^[a-zA-Z0-9._:/-]+$/.test(model) ? model : '';
  const combinedPrompt = system ? \`SYSTEM INSTRUCTIONS:\\n\${system}\\n\\nUSER REQUEST:\\n\${prompt}\` : prompt;

  if (provider === 'bridge:codex') {
    if (!capabilities.codex) throw new Error('codex CLI not found in PATH on this machine.');
    const outFile = path.join(
      os.tmpdir(),
      \`outlier-codex-\${process.pid}-\${Date.now()}-\${crypto.randomBytes(4).toString('hex')}.txt\`
    );
    const cliArgs = ['exec', '--skip-git-repo-check', '-o', outFile];
    if (explicitModel) cliArgs.push('-m', explicitModel);
    const imgs = Array.isArray(job?.payload?.imagePaths) ? job.payload.imagePaths.slice(0, 8) : [];
    for (const imgPath of imgs) {
      if (typeof imgPath === 'string' && imgPath.trim()) cliArgs.push('-i', imgPath.trim());
    }
    cliArgs.push('-');
    try {
      const stdoutText = await runCliWithStdin('codex', cliArgs, combinedPrompt);
      const fileText = await fs.readFile(outFile, 'utf8').catch(() => '');
      const text = String(fileText || stdoutText || '').trim();
      if (!text) throw new Error('codex CLI returned an empty response.');
      return { text, engine: 'bridge:codex', latencyMs: Date.now() - started };
    } finally {
      await fs.unlink(outFile).catch(() => {});
    }
  }

  if (provider === 'bridge:claude') {
    if (!capabilities.claude) throw new Error('claude CLI not found in PATH on this machine.');
    const cliArgs = ['-p', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'text'];
    if (explicitModel) cliArgs.push('--model', explicitModel);
    const text = await runCliWithStdin('claude', cliArgs, combinedPrompt);
    return { text, engine: 'bridge:claude', latencyMs: Date.now() - started };
  }

  if (provider === 'bridge:gemini' || provider === 'bridge:gemini_cli') {
    if (!capabilities.gemini_cli) throw new Error('gemini CLI not found in PATH on this machine.');
    const cliArgs = ['-p', combinedPrompt];
    if (explicitModel) cliArgs.unshift('-m', explicitModel);
    const text = await runCliWithStdin('gemini', cliArgs, null);
    return { text, engine: 'bridge:gemini', latencyMs: Date.now() - started };
  }

  if (provider === 'bridge:ollama') {
    if (!capabilities.ollama) throw new Error(\`Ollama not reachable at \${ollamaUrl}\`);
    const imagesB64 = Array.isArray(job?.payload?.imagesBase64) ? job.payload.imagesBase64.slice(0, 6) : [];
    const chosenModel =
      explicitModel ||
      (imagesB64.length && capabilities.ollamaVisionModels && capabilities.ollamaVisionModels[0]) ||
      (capabilities.ollamaModels && capabilities.ollamaModels[0]) ||
      'gemma4:26b';
    if (imagesB64.length) {
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: prompt, images: imagesB64 });
      const res = await fetch(\`\${ollamaUrl}/api/chat\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: chosenModel, messages, stream: false }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(\`Ollama vision error (\${res.status}): \${errText.slice(0, 300)}\`);
      }
      const data = await res.json();
      const text = String(data?.message?.content || '').trim();
      return { text, engine: \`bridge:ollama-vision (\${chosenModel})\`, latencyMs: Date.now() - started };
    }
    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: prompt });
    const res = await fetch(\`\${ollamaUrl}/v1/chat/completions\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: chosenModel, messages, stream: false }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(\`Ollama error (\${res.status}): \${errText.slice(0, 300)}\`);
    }
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    return { text, engine: \`bridge:ollama (\${chosenModel})\`, latencyMs: Date.now() - started };
  }

  throw new Error(\`Unsupported bridge provider: \${provider}\`);
}

function authHeaders(token, extra = {}) {
  return {
    Authorization: \`Bearer \${token}\`,
    'X-Bridge-Token': token,
    ...extra,
  };
}

async function registerWithPairCode({ server, pairCode, deviceName, ollamaUrl }) {
  const capabilities = await scanCapabilities(ollamaUrl);
  const detected = detectedLabels(capabilities);
  console.log(\`   Found  : \${detected.length ? detected.join(', ') : 'None yet (install codex, claude, gemini, or ollama)'}\`);

  const regRes = await fetch(\`\${server}/api/bridge/register\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairCode,
      deviceName,
      capabilities,
    }),
  });
  const regData = await regRes.json().catch(() => ({}));
  if (!regRes.ok || !regData.ok || !regData.token) {
    throw new Error(regData.message || regRes.statusText || \`HTTP \${regRes.status}\`);
  }
  return {
    bridgeId: regData.bridgeId,
    bridgeToken: regData.token,
    capabilities,
  };
}

// ───────────────────────── macOS LaunchAgent + Native Menu Bar Helpers ─────────────────────────

function getMacUid() {
  return typeof process.getuid === 'function' ? process.getuid() : 501;
}

async function launchctlRun(cmdArgs) {
  try {
    await execFileAsync('/bin/launchctl', cmdArgs, { timeout: 10000 });
    return true;
  } catch {
    return false;
  }
}

function buildDaemonPlist() {
  return \`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>\${xmlEscape(DAEMON_LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>\${xmlEscape(process.execPath)}</string>
    <string>\${xmlEscape(INSTALLED_SCRIPT_PATH)}</string>
    <string>--daemon</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>\${xmlEscape(ENHANCED_PATH)}</string>
    <key>HOME</key>
    <string>\${xmlEscape(HOME_DIR)}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
  <key>StandardOutPath</key>
  <string>\${xmlEscape(LOG_FILE)}</string>
  <key>StandardErrorPath</key>
  <string>\${xmlEscape(LOG_FILE)}</string>
</dict>
</plist>
\`;
}

function buildMenuAppInfoPlist() {
  return \`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Outlier Bridge</string>
  <key>CFBundleDisplayName</key>
  <string>Outlier Bridge</string>
  <key>CFBundleIdentifier</key>
  <string>\${xmlEscape(MENU_LABEL)}</string>
  <key>CFBundleVersion</key>
  <string>1.0.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>CFBundleExecutable</key>
  <string>OutlierBridgeMenu</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
\`;
}

function buildMenuLaunchAgentPlist() {
  return \`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>\${xmlEscape(MENU_LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>\${xmlEscape(MENU_APP_BIN)}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
</dict>
</plist>
\`;
}

async function installMacMenuBarApp() {
  const swiftc = await findCommand('swiftc');
  if (!swiftc) {
    console.log('   ℹ️  swiftc not found (install Xcode Command Line Tools for the macOS Menu Bar icon); 24/7 daemon will still run.');
    return false;
  }

  const tmpSwift = path.join(os.tmpdir(), \`outlier-bridge-menu-\${process.pid}.swift\`);
  try {
    await fs.mkdir(path.dirname(MENU_APP_BIN), { recursive: true });
    const src = MENU_BAR_SWIFT_SOURCE.replaceAll('__NODE_EXEC_PATH__', process.execPath.replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"'));
    await fs.writeFile(tmpSwift, src, 'utf8');
    await execFileAsync(swiftc, ['-O', '-framework', 'Cocoa', '-o', MENU_APP_BIN, tmpSwift], {
      timeout: 60000,
      maxBuffer: 4 * 1024 * 1024,
    });
    await fs.chmod(MENU_APP_BIN, 0o755);
    await fs.writeFile(MENU_APP_PLIST, buildMenuAppInfoPlist(), 'utf8');
    await fs.mkdir(LAUNCH_AGENTS_DIR, { recursive: true });
    await fs.writeFile(MENU_PLIST_PATH, buildMenuLaunchAgentPlist(), 'utf8');

    const uid = getMacUid();
    await launchctlRun(['bootout', \`gui/\${uid}/\${MENU_LABEL}\`]);
    const booted = await launchctlRun(['bootstrap', \`gui/\${uid}\`, MENU_PLIST_PATH]);
    if (!booted) {
      await launchctlRun(['unload', MENU_PLIST_PATH]);
      await launchctlRun(['load', '-w', MENU_PLIST_PATH]);
    }
    await ensureConfigDir();
    await fs.writeFile(MENU_VERSION_FILE, \`\${MENU_BAR_VERSION}\\n\`, 'utf8').catch(() => {});
    return true;
  } catch (err) {
    console.warn(\`   ⚠️  Menu Bar app build skipped (\${err.message.slice(0, 140)}); 24/7 daemon is still active.\`);
    return false;
  } finally {
    await fs.unlink(tmpSwift).catch(() => {});
  }
}

async function ensureMenuBarUpToDate({ force = false } = {}) {
  if (!IS_MAC) return false;
  if (!force && !existsSync(MENU_PLIST_PATH) && !existsSync(MENU_APP_BIN)) {
    return false;
  }
  let installedVer = '';
  try {
    installedVer = String(await fs.readFile(MENU_VERSION_FILE, 'utf8')).trim();
  } catch {}
  if (!force && installedVer === MENU_BAR_VERSION && existsSync(MENU_APP_BIN)) {
    return false;
  }
  console.log(\`[\${new Date().toISOString()}] ↻ Updating macOS Menu Bar app to v\${MENU_BAR_VERSION}...\`);
  return installMacMenuBarApp();
}

async function performSelfUpdate({ server, expectedVersion = '', expectedSha256 = '', force = false, bypassCooldown = false, daemonMode = false }) {
  const cleanServer = String(server || '').replace(/\\/+$/, '');
  if (!cleanServer || !/^https?:\\/\\//i.test(cleanServer)) {
    return { updated: false, reason: 'invalid_server' };
  }
  if (!force && expectedVersion && expectedVersion === BRIDGE_VERSION) {
    return { updated: false, reason: 'already_current' };
  }

  // Cooldown guard so a broken proxy or bad script can never trigger a crash-loop
  if (!force && !bypassCooldown) {
    const state = await readJsonSafe(UPDATE_STATE_FILE);
    if (
      state &&
      state.lastFailedVersion &&
      (!expectedVersion || state.lastFailedVersion === expectedVersion) &&
      state.lastFailedAt &&
      Date.now() - Number(state.lastFailedAt) < AUTO_UPDATE_COOLDOWN_MS
    ) {
      return { updated: false, reason: 'cooldown_active' };
    }
  }

  const tmpPath = path.join(CONFIG_DIR, \`outlier-bridge.next.\${process.pid}.\${Date.now()}.mjs\`);
  const recordFailure = async (ver, errMsg) => {
    await ensureConfigDir().catch(() => {});
    await atomicWriteJson(
      UPDATE_STATE_FILE,
      {
        lastFailedVersion: ver || expectedVersion || 'unknown',
        lastFailedAt: Date.now(),
        lastError: String(errMsg || '').slice(0, 200),
      },
      0o644
    ).catch(() => {});
  };

  try {
    await ensureConfigDir();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(\`\${cleanServer}/api/bridge/script\`, {
      headers: { 'Cache-Control': 'no-store' },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(\`HTTP \${res.status} fetching updated bridge script\`);
    }
    const headerVersion = String(res.headers.get('x-bridge-version') || '').trim();
    const headerSha256 = String(res.headers.get('x-bridge-sha256') || '').trim().toLowerCase();
    const body = await res.text();
    if (!body || body.length < 1000) {
      throw new Error('Downloaded bridge script was unexpectedly empty.');
    }

    const actualSha = crypto.createHash('sha256').update(body, 'utf8').digest('hex');
    if (headerSha256 && actualSha !== headerSha256) {
      throw new Error(\`SHA-256 mismatch (got \${actualSha.slice(0, 12)}, expected \${headerSha256.slice(0, 12)})\`);
    }
    if (expectedSha256 && actualSha !== String(expectedSha256).toLowerCase()) {
      throw new Error(\`Expected SHA-256 mismatch (\${actualSha.slice(0, 12)})\`);
    }

    const verMatch = body.match(/const\\s+BRIDGE_VERSION\\s*=\\s*['"]([a-f0-9]{6,32})['"]/);
    const downloadedVersion = (verMatch && verMatch[1]) || headerVersion || actualSha.slice(0, 12);
    if (!force && downloadedVersion === BRIDGE_VERSION) {
      return { updated: false, reason: 'already_current', version: downloadedVersion };
    }

    await fs.writeFile(tmpPath, body, { encoding: 'utf8', mode: 0o755 });
    if (!IS_WIN) await fs.chmod(tmpPath, 0o755).catch(() => {});

    // Syntax-validate the candidate script with Node before atomically swapping it live
    await execFileAsync(process.execPath, ['--check', tmpPath], {
      timeout: 10000,
      env: { ...process.env, PATH: ENHANCED_PATH },
    });

    // Atomic replacement (leaves ~/.outlier-lab/bridge.json pairing credentials completely intact!)
    await fs.rename(tmpPath, INSTALLED_SCRIPT_PATH);
    await atomicWriteJson(
      UPDATE_STATE_FILE,
      {
        lastUpdatedAt: Date.now(),
        fromVersion: BRIDGE_VERSION,
        toVersion: downloadedVersion,
        sha256: actualSha,
      },
      0o644
    ).catch(() => {});

    // Let the newly installed script refresh the macOS Menu Bar app if its Swift source changed
    if (IS_MAC && (existsSync(MENU_PLIST_PATH) || existsSync(MENU_APP_BIN))) {
      await execFileAsync(process.execPath, [INSTALLED_SCRIPT_PATH, '--sync-menu'], {
        timeout: 70000,
        env: { ...process.env, PATH: ENHANCED_PATH },
      }).catch((err) => {
        console.warn(\`[\${new Date().toISOString()}] ⚠️ Menu Bar sync warning: \${String(err?.message || err).slice(0, 140)}\`);
      });
    }

    console.log(
      \`[\${new Date().toISOString()}] ✅ Auto-updated Outlier Bridge v\${BRIDGE_VERSION} → v\${downloadedVersion} (pairing preserved)\`
    );

    if (daemonMode) {
      // On macOS LaunchAgent (KeepAlive=true), exiting 0 causes launchd to respawn the new script within ~1-2s.
      // On Linux/Windows without launchd KeepAlive, spawn the updated daemon directly before exiting.
      if (!IS_MAC) {
        if (IS_WIN) await installWindowsBackground().catch(() => {});
        else await installLinuxBackground().catch(() => {});
      }
      setTimeout(() => process.exit(0), 250);
    }

    return { updated: true, fromVersion: BRIDGE_VERSION, toVersion: downloadedVersion, sha256: actualSha };
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    await recordFailure(expectedVersion, err?.message || err);
    console.warn(\`[\${new Date().toISOString()}] ⚠️ Bridge update skipped: \${String(err?.message || err).slice(0, 180)}\`);
    return { updated: false, reason: 'error', error: String(err?.message || err) };
  }
}

async function bootMacDaemon() {
  await fs.mkdir(LOG_DIR, { recursive: true });
  await fs.mkdir(LAUNCH_AGENTS_DIR, { recursive: true });
  await fs.writeFile(DAEMON_PLIST_PATH, buildDaemonPlist(), 'utf8');
  const uid = getMacUid();
  await launchctlRun(['bootout', \`gui/\${uid}/\${DAEMON_LABEL}\`]);
  const booted = await launchctlRun(['bootstrap', \`gui/\${uid}\`, DAEMON_PLIST_PATH]);
  if (!booted) {
    await launchctlRun(['unload', DAEMON_PLIST_PATH]);
    await launchctlRun(['load', '-w', DAEMON_PLIST_PATH]);
  }
  await launchctlRun(['kickstart', '-k', \`gui/\${uid}/\${DAEMON_LABEL}\`]);
}

async function installWindowsBackground() {
  if (!WIN_STARTUP_VBS) {
    throw new Error('APPDATA environment variable not found for Windows Startup installation.');
  }
  await fs.mkdir(path.dirname(WIN_STARTUP_VBS), { recursive: true });
  const nodeEsc = process.execPath.replace(/"/g, '""');
  const scriptEsc = INSTALLED_SCRIPT_PATH.replace(/"/g, '""');
  const vbs = \`Set WshShell = CreateObject("WScript.Shell")\\r\\nWshShell.Run """\${nodeEsc}"" ""\${scriptEsc}"" --daemon", 0, False\\r\\n\`;
  await fs.writeFile(WIN_STARTUP_VBS, vbs, 'utf8');
  const child = spawn('wscript.exe', [WIN_STARTUP_VBS], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function installLinuxBackground() {
  const child = spawn(process.execPath, [INSTALLED_SCRIPT_PATH, '--daemon'], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PATH: ENHANCED_PATH },
  });
  child.unref();
}

async function waitForDaemonOnline(timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const st = await readJsonSafe(STATUS_FILE);
    if (st && st.state === 'connected' && st.updatedAt && Date.now() - Number(st.updatedAt) < 15000) {
      return st;
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return readJsonSafe(STATUS_FILE);
}

// ───────────────────────── CLI Mode Handlers ─────────────────────────

async function runInstall() {
  console.log('\\n⚡ Outlier Lab — 24/7 Background Bridge Installer');
  await ensureConfigDir();

  // 1. Copy running script into ~/.outlier-lab/outlier-bridge.mjs
  if (path.resolve(__filename) !== path.resolve(INSTALLED_SCRIPT_PATH)) {
    await fs.copyFile(__filename, INSTALLED_SCRIPT_PATH);
    if (!IS_WIN) await fs.chmod(INSTALLED_SCRIPT_PATH, 0o755).catch(() => {});
  }

  const existing = await readJsonSafe(CREDS_FILE);
  const server = (args.server || process.env.OUTLIER_BRIDGE_SERVER || existing?.server || '').replace(/\\/+$/, '');
  const pairCode = (args.pair || process.env.OUTLIER_BRIDGE_PAIR || '').trim().toUpperCase();
  const deviceName = (args.name || existing?.deviceName || os.hostname() || 'Local Machine').slice(0, 80);
  const ollamaUrl = (args.ollamaUrl || process.env.OLLAMA_HOST || existing?.ollamaUrl || 'http://127.0.0.1:11434').replace(/\\/+$/, '');

  if (!server || !/^https?:\\/\\//i.test(server)) {
    console.error('❌ Error: Provide --server "https://outlier.aisimple.co"');
    process.exit(1);
  }

  console.log(\`   Server : \${server}\`);
  console.log(\`   Device : \${deviceName}\`);

  let creds = existing;
  if (pairCode || !creds?.bridgeToken || !creds?.bridgeId || creds?.server !== server) {
    if (!pairCode) {
      console.error('❌ Error: Provide --pair "OL-XXXX-XXXX" generated in Settings -> AI Engine & Bridge');
      process.exit(1);
    }
    console.log('   Scanning local CLIs (codex, claude, gemini, ollama, zerodrive, ffmpeg)...');
    const reg = await registerWithPairCode({ server, pairCode, deviceName, ollamaUrl });
    creds = {
      server,
      bridgeId: reg.bridgeId,
      bridgeToken: reg.bridgeToken,
      deviceName,
      ollamaUrl,
      installedAt: new Date().toISOString(),
    };
    await atomicWriteJson(CREDS_FILE, creds, 0o600);
    await writeStatus({
      state: 'reconnecting',
      server,
      bridgeId: reg.bridgeId,
      deviceName,
      capabilities: reg.capabilities,
      lastHeartbeatAt: null,
      jobsCompleted: 0,
      lastJobAt: null,
      pid: process.pid,
    });
    console.log(\`   Paired : \${reg.bridgeId} (credentials saved to ~/.outlier-lab/bridge.json [0600])\`);
  } else {
    console.log(\`   Reusing saved pairing \${creds.bridgeId} from ~/.outlier-lab/bridge.json\`);
  }

  let menuBarInstalled = false;
  if (IS_MAC) {
    console.log('   Installing 24/7 macOS LaunchAgent (auto-starts on login & reconnects after sleep)...');
    await bootMacDaemon();
    console.log('   Building native macOS Menu Bar status icon (~/Applications/Outlier Bridge.app)...');
    menuBarInstalled = await installMacMenuBarApp();
  } else if (IS_WIN) {
    console.log('   Installing Windows Startup background launcher...');
    await installWindowsBackground();
  } else {
    console.log('   Starting detached background bridge daemon...');
    await installLinuxBackground();
  }

  const live = await waitForDaemonOnline(5000);
  if (live?.state === 'connected') {
    console.log(\`   Status : Connected (PID \${live.pid || 'background'})\`);
  } else {
    console.log('   Status : Background daemon started (completing initial heartbeat)...');
  }

  if (IS_MAC && menuBarInstalled) {
    console.log('\\n✅ Running 24/7 in background + macOS Menu Bar — you can close this Terminal window now!\\n');
  } else {
    console.log('\\n✅ Running 24/7 in background — you can close this Terminal window now!\\n');
  }
  console.log('   Useful commands:');
  console.log('     Status    : node ~/.outlier-lab/outlier-bridge.mjs --status');
  console.log('     Update    : node ~/.outlier-lab/outlier-bridge.mjs --update');
  console.log('     Restart   : node ~/.outlier-lab/outlier-bridge.mjs --restart');
  console.log('     Uninstall : node ~/.outlier-lab/outlier-bridge.mjs --uninstall\\n');
  process.exit(0);
}

async function runUpdate() {
  const creds = await readJsonSafe(CREDS_FILE);
  const server = (args.server || process.env.OUTLIER_BRIDGE_SERVER || creds?.server || '').replace(/\\/+$/, '');
  if (!server || !/^https?:\\/\\//i.test(server)) {
    console.error('❌ No paired server found in ~/.outlier-lab/bridge.json. Pass --server "https://outlier.aisimple.co"');
    process.exit(1);
  }
  console.log(\`\\n⚡ Checking Outlier Lab Bridge updates from \${server} (current: v\${BRIDGE_VERSION})...\`);
  const res = await performSelfUpdate({ server, force: false, bypassCooldown: true, daemonMode: false });
  if (res.updated) {
    console.log(\`✅ Updated Bridge CLI to v\${res.toVersion} (pairing preserved). Restarting background daemon...\`);
    if (IS_MAC && existsSync(DAEMON_PLIST_PATH)) {
      const uid = getMacUid();
      await launchctlRun(['kickstart', '-k', \`gui/\${uid}/\${DAEMON_LABEL}\`]);
      const live = await waitForDaemonOnline(5000);
      console.log(\`   Daemon status: \${live?.state || 'starting'} (v\${live?.bridgeVersion || res.toVersion})\\n\`);
    } else if (!IS_MAC && creds?.bridgeToken) {
      const st = await readJsonSafe(STATUS_FILE);
      if (st?.pid && isPidAlive(st.pid)) {
        try { process.kill(Number(st.pid), 'SIGTERM'); } catch {}
      }
      if (IS_WIN) await installWindowsBackground().catch(() => {});
      else await installLinuxBackground().catch(() => {});
    }
    process.exit(0);
  }
  if (res.reason === 'already_current') {
    const menuUpdated = await ensureMenuBarUpToDate({ force: false });
    console.log(
      menuUpdated
        ? \`✅ Bridge CLI is up to date (v\${BRIDGE_VERSION}); refreshed macOS Menu Bar app (v\${MENU_BAR_VERSION}).\\n\`
        : \`✅ Already up to date (Bridge v\${BRIDGE_VERSION} · Menu Bar v\${MENU_BAR_VERSION}).\\n\`
    );
    process.exit(0);
  }
  console.error(\`❌ Update failed: \${res.error || res.reason}\\n\`);
  process.exit(1);
}

async function runSyncMenu() {
  if (IS_MAC) {
    await ensureMenuBarUpToDate({ force: false });
  }
  process.exit(0);
}

async function runStatus() {
  const creds = await readJsonSafe(CREDS_FILE);
  const st = await readJsonSafe(STATUS_FILE);
  const pidAlive = st?.pid ? isPidAlive(st.pid) : false;
  const ageSec = st?.updatedAt ? Math.max(0, Math.round((Date.now() - Number(st.updatedAt)) / 1000)) : null;
  const effectiveState =
    st?.state === 'connected' && ageSec !== null && ageSec <= 90 && (pidAlive || ageSec <= 30)
      ? 'connected'
      : st?.state === 'reconnecting' && ageSec !== null && ageSec <= 120
        ? 'reconnecting'
        : 'offline';
  const clis = st?.capabilities ? detectedLabels(st.capabilities) : [];

  console.log('\\n⚡ Outlier Lab Bridge Status');
  console.log(\`   State          : \${effectiveState}\`);
  console.log(\`   Version        : v\${st?.bridgeVersion || BRIDGE_VERSION} (Menu Bar v\${MENU_BAR_VERSION} · auto-update ON)\`);
  console.log(\`   Device         : \${st?.deviceName || creds?.deviceName || '(not installed)'}\`);
  console.log(\`   Bridge ID      : \${st?.bridgeId || creds?.bridgeId || '(none)'}\`);
  console.log(\`   Server         : \${st?.server || creds?.server || '(none)'}\`);
  console.log(\`   Daemon PID     : \${st?.pid ? \`\${st.pid} (\${pidAlive ? 'running' : 'stopped'})\` : '(none)'}\`);
  console.log(\`   Detected CLIs  : \${clis.length ? clis.join(', ') : 'None'}\`);
  console.log(\`   Jobs Served    : \${st?.jobsCompleted ?? 0}\`);
  console.log(\`   Last Heartbeat : \${ageSec !== null ? \`\${ageSec}s ago\` : 'never'}\`);
  if (IS_MAC) {
    console.log(\`   LaunchAgent    : \${existsSync(DAEMON_PLIST_PATH) ? 'installed' : 'not installed'}\`);
    console.log(\`   Menu Bar App   : \${existsSync(MENU_APP_BIN) ? 'installed' : 'not installed'}\`);
    console.log(\`   Log File       : \${LOG_FILE}\`);
  }
  console.log('');
  process.exit(0);
}

async function runRestart() {
  if (IS_MAC) {
    const uid = getMacUid();
    const ok = await launchctlRun(['kickstart', '-k', \`gui/\${uid}/\${DAEMON_LABEL}\`]);
    if (!ok && existsSync(DAEMON_PLIST_PATH)) {
      await bootMacDaemon();
    }
    const live = await waitForDaemonOnline(5000);
    console.log(\`✅ Bridge daemon restarted (\${live?.state || 'starting'}).\`);
    process.exit(0);
  }
  const st = await readJsonSafe(STATUS_FILE);
  if (st?.pid && isPidAlive(st.pid)) {
    try { process.kill(Number(st.pid), 'SIGTERM'); } catch {}
  }
  if (IS_WIN) await installWindowsBackground();
  else await installLinuxBackground();
  const live = await waitForDaemonOnline(5000);
  console.log(\`✅ Bridge daemon restarted (\${live?.state || 'starting'}).\`);
  process.exit(0);
}

async function runUninstall() {
  console.log('\\nRemoving Outlier Lab Bridge...');
  const creds = await readJsonSafe(CREDS_FILE);
  const st = await readJsonSafe(STATUS_FILE);

  if (creds?.server && creds?.bridgeId && creds?.bridgeToken) {
    try {
      await fetch(\`\${creds.server}/api/bridge/devices/\${encodeURIComponent(creds.bridgeId)}\`, {
        method: 'DELETE',
        headers: authHeaders(creds.bridgeToken),
      });
      console.log(\`   Revoked remote device \${creds.bridgeId}\`);
    } catch {}
  }

  if (IS_MAC) {
    const uid = getMacUid();
    await launchctlRun(['bootout', \`gui/\${uid}/\${DAEMON_LABEL}\`]);
    await launchctlRun(['bootout', \`gui/\${uid}/\${MENU_LABEL}\`]);
    await fs.unlink(DAEMON_PLIST_PATH).catch(() => {});
    await fs.unlink(MENU_PLIST_PATH).catch(() => {});
    await fs.rm(MENU_APP_DIR, { recursive: true, force: true }).catch(() => {});
  } else if (IS_WIN && WIN_STARTUP_VBS) {
    await fs.unlink(WIN_STARTUP_VBS).catch(() => {});
  }

  if (st?.pid && Number(st.pid) !== process.pid && isPidAlive(st.pid)) {
    try { process.kill(Number(st.pid), 'SIGTERM'); } catch {}
  }

  await fs.unlink(CREDS_FILE).catch(() => {});
  await fs.unlink(STATUS_FILE).catch(() => {});
  console.log('✅ Outlier Lab Bridge disconnected & uninstalled cleanly.\\n');
  process.exit(0);
}

async function runPollLoop({ server, bridgeId, token, deviceName, ollamaUrl, daemonMode, initialCapabilities }) {
  let capabilities = initialCapabilities || (await scanCapabilities(ollamaUrl));
  let scanCounter = 0;
  let errorStreak = 0;
  let jobsCompleted = 0;
  let lastJobAt = null;
  let lastHeartbeatAt = null;
  let latestBridgeVersion = BRIDGE_VERSION;
  let stopped = false;

  const publish = (state, error = '') =>
    writeStatus({
      state,
      server,
      bridgeId,
      deviceName,
      capabilities,
      bridgeVersion: BRIDGE_VERSION,
      menuBarVersion: MENU_BAR_VERSION,
      latestBridgeVersion,
      lastHeartbeatAt,
      jobsCompleted,
      lastJobAt,
      pid: process.pid,
      ...(error ? { error: String(error).slice(0, 200) } : {}),
    });

  const handleStop = async () => {
    if (stopped) return;
    stopped = true;
    await publish('offline');
    // In --daemon mode, NEVER call DELETE /api/bridge/devices/:id on SIGTERM/SIGINT
    // so reboots, sleeps, and LaunchAgent restarts reconnect seamlessly without re-pairing!
    if (!daemonMode) {
      console.log('\\nDisconnecting bridge...');
      try {
        await fetch(\`\${server}/api/bridge/devices/\${encodeURIComponent(bridgeId)}\`, {
          method: 'DELETE',
          headers: authHeaders(token),
        });
      } catch {}
    } else {
      console.log(\`[\${new Date().toISOString()}] Daemon stopping gracefully (credentials preserved for auto-reconnect).\`);
    }
    process.exit(0);
  };

  process.on('SIGINT', handleStop);
  process.on('SIGTERM', handleStop);

  await publish('reconnecting');

  while (!stopped) {
    try {
      scanCounter += 1;
      if (scanCounter % 8 === 0) {
        capabilities = await scanCapabilities(ollamaUrl);
      }

      const pollRes = await fetch(\`\${server}/api/bridge/poll\`, {
        method: 'POST',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ capabilities }),
      });

      if (pollRes.status === 401 || pollRes.status === 404) {
        console.error('❌ Bridge session was revoked from the app UI. Re-pair to reconnect.');
        await publish('offline', 'Session revoked — re-pair in Settings');
        if (daemonMode) {
          // Back off for 60s so LaunchAgent KeepAlive does not spin-loop while revoked
          await new Promise((r) => setTimeout(r, 60000));
        }
        process.exit(1);
      }
      if (!pollRes.ok) {
        throw new Error(\`HTTP \${pollRes.status} \${pollRes.statusText}\`);
      }

      const pollData = await pollRes.json().catch(() => ({}));
      if (pollData?.disconnected) {
        console.error('❌ Bridge session was disconnected from the app UI. Re-pair to reconnect.');
        await publish('offline', 'Disconnected from UI');
        if (daemonMode) {
          await new Promise((r) => setTimeout(r, 60000));
        }
        process.exit(1);
      }

      errorStreak = 0;
      lastHeartbeatAt = Date.now();
      if (pollData?.latestBridgeVersion && typeof pollData.latestBridgeVersion === 'string') {
        latestBridgeVersion = pollData.latestBridgeVersion;
      }
      await publish('connected');

      const job = pollData?.job;
      if (job && job.jobId) {
        console.log(\`▶ [\${new Date().toLocaleTimeString()}] Running \${job.provider || job.jobType} job \${job.jobId}...\`);
        let payload;
        try {
          const result = await executeJob(job, capabilities, ollamaUrl, { server, token });
          jobsCompleted += 1;
          lastJobAt = Date.now();
          console.log(\`✓ [\${new Date().toLocaleTimeString()}] Completed via \${result.engine} in \${result.latencyMs}ms\`);
          payload = { jobId: job.jobId, ok: true, ...result };
        } catch (err) {
          console.error(\`✗ [\${new Date().toLocaleTimeString()}] Failed: \${err.message}\`);
          payload = { jobId: job.jobId, ok: false, error: err.message };
        }
        await publish('connected');
        let submitted = false;
        for (let attempt = 1; attempt <= 3 && !submitted; attempt++) {
          try {
            const resSubmit = await fetch(\`\${server}/api/bridge/result\`, {
              method: 'POST',
              headers: authHeaders(token, { 'Content-Type': 'application/json' }),
              body: JSON.stringify(payload),
            });
            if (resSubmit.ok || resSubmit.status < 500 && resSubmit.status !== 429) {
              submitted = true;
            } else if (attempt < 3) {
              await new Promise((r) => setTimeout(r, attempt * 1500));
            }
          } catch {
            if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
          }
        }
      }

      // Zero-touch silent auto-update when idle (preserves ~/.outlier-lab/bridge.json pairing!)
      if (
        daemonMode &&
        !args.noAutoUpdate &&
        pollData?.latestBridgeVersion &&
        pollData.latestBridgeVersion !== BRIDGE_VERSION
      ) {
        const upd = await performSelfUpdate({
          server,
          expectedVersion: pollData.latestBridgeVersion,
          expectedSha256: pollData.scriptSha256 || '',
          daemonMode: true,
        });
        if (upd.updated) {
          stopped = true;
          break;
        }
      }

      // Honor server-directed idle poll pacing (prevents serverless Firestore quota exhaustion!)
      if (!job && !stopped) {
        const serverDelay = Number(pollData?.pollAfterMs);
        const idleDelayMs = Number.isFinite(serverDelay)
          ? Math.max(0, Math.min(60000, serverDelay))
          : 2000;
        if (idleDelayMs > 0) {
          await new Promise((r) => setTimeout(r, idleDelayMs));
        }
      }
    } catch (err) {
      if (!stopped) {
        errorStreak = Math.min(errorStreak + 1, 6);
        const isQuota = /429|quota/i.test(String(err?.message || ''));
        const baseDelay = isQuota
          ? Math.min(60000, 15000 * errorStreak)
          : Math.min(30000, 2000 * Math.pow(2, errorStreak - 1));
        const jitter = Math.floor(Math.random() * 600);
        const waitMs = baseDelay + jitter;
        await publish('reconnecting', err.message);
        console.warn(\`⚠ Poll retry in \${(waitMs / 1000).toFixed(1)}s: \${err.message}\`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
}

async function runDaemon() {
  const creds = await readJsonSafe(CREDS_FILE);
  if (!creds?.server || !creds?.bridgeId || !creds?.bridgeToken) {
    console.error('❌ Missing ~/.outlier-lab/bridge.json. Run with --server ... --pair ... --install first.');
    await writeStatus({ state: 'offline', error: 'Not paired yet', pid: process.pid });
    process.exit(1);
  }
  const server = String(creds.server).replace(/\\/+$/, '');
  const deviceName = String(creds.deviceName || os.hostname() || 'Local Machine').slice(0, 80);
  const ollamaUrl = String(creds.ollamaUrl || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\\/+$/, '');
  console.log(\`[\${new Date().toISOString()}] ⚡ Outlier Lab Bridge Daemon v\${BRIDGE_VERSION} started (ID: \${creds.bridgeId}, Server: \${server})\`);
  // Keep macOS Menu Bar app automatically in sync whenever a daemon update ships a newer Swift UI
  await ensureMenuBarUpToDate({ force: false }).catch(() => {});
  await runPollLoop({
    server,
    bridgeId: creds.bridgeId,
    token: creds.bridgeToken,
    deviceName,
    ollamaUrl,
    daemonMode: true,
  });
}

async function runForeground() {
  const server = (args.server || process.env.OUTLIER_BRIDGE_SERVER || '').replace(/\\/+$/, '');
  const pairCode = (args.pair || process.env.OUTLIER_BRIDGE_PAIR || '').trim().toUpperCase();
  const deviceName = (args.name || os.hostname() || 'Local Machine').slice(0, 80);
  const ollamaUrl = (args.ollamaUrl || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\\/+$/, '');

  if (!server || !/^https?:\\/\\//i.test(server)) {
    console.error('Error: Provide --server "https://outlier.aisimple.co" (or use --status / --restart / --uninstall)');
    process.exit(1);
  }
  if (!pairCode) {
    console.error('Error: Provide --pair "OL-XXXX-XXXX" generated in Settings -> AI Engine & Bridge');
    process.exit(1);
  }

  console.log('\\n⚡ Outlier Lab Local Subscription Bridge (Foreground Mode)');
  console.log(\`   Server : \${server}\`);
  console.log(\`   Device : \${deviceName}\`);
  console.log('   Scanning local CLIs (codex, claude, gemini, ollama, zerodrive, ffmpeg)...');

  const reg = await registerWithPairCode({ server, pairCode, deviceName, ollamaUrl });
  console.log(\`\\n✅ Bridge connected! (ID: \${reg.bridgeId})\`);
  console.log('   Tip: Add --install to run 24/7 in background + macOS Menu Bar without keeping Terminal open.');
  console.log('   Press Ctrl+C to disconnect.\\n');

  await runPollLoop({
    server,
    bridgeId: reg.bridgeId,
    token: reg.bridgeToken,
    deviceName,
    ollamaUrl,
    daemonMode: false,
    initialCapabilities: reg.capabilities,
  });
}

async function main() {
  if (args.probeMedia) {
    const telemetry = await collectBridgeMediaTelemetry(args.probeMedia);
    console.log(JSON.stringify(telemetry || { available: false }));
    return;
  }
  if (args.scanCapabilities) {
    const capabilities = await scanCapabilities(args.ollamaUrl || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434');
    console.log(JSON.stringify({ capabilities, detectedLabels: detectedLabels(capabilities) }));
    return;
  }
  if (args.status) return runStatus();
  if (args.update) return runUpdate();
  if (args.syncMenu) return runSyncMenu();
  if (args.restart) return runRestart();
  if (args.uninstall) return runUninstall();
  if (args.install) return runInstall();
  if (args.daemon) return runDaemon();
  return runForeground();
}

main().catch((err) => {
  console.error('Bridge error:', err.message);
  process.exit(1);
});
`;
}

export function getBridgeScriptInfo() {
  if (_cachedBridgeScriptInfo) return _cachedBridgeScriptInfo;
  const rawTemplate = buildRawBridgeScriptTemplate();
  const bridgeVersion = crypto.createHash('sha256').update(rawTemplate, 'utf8').digest('hex').slice(0, 12);
  const script = rawTemplate.replaceAll('__BRIDGE_VERSION__', bridgeVersion);
  const sha256 = crypto.createHash('sha256').update(script, 'utf8').digest('hex');
  _cachedBridgeScriptInfo = {
    script,
    bridgeVersion,
    menuBarVersion: MENU_BAR_VERSION,
    sha256,
  };
  return _cachedBridgeScriptInfo;
}

export function generateBridgeScript() {
  return getBridgeScriptInfo().script;
}

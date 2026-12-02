// Generates the self-contained, zero-dependency local bridge daemon (outlier-bridge.mjs)
// with 24/7 background service installation (macOS LaunchAgent + native Cocoa Menu Bar app,
// Windows Startup VBS launcher, Linux systemd/detached daemon) so users can close Terminal forever.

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
        if (caps["codex"] as? Bool) == true { cliNames.append("Codex") }
        if (caps["claude"] as? Bool) == true { cliNames.append("Claude") }
        if (caps["gemini_cli"] as? Bool) == true { cliNames.append("Gemini") }
        if (caps["ollama"] as? Bool) == true { cliNames.append("Ollama") }
        if (caps["zerodrive"] as? Bool) == true { cliNames.append("ZeroDrive") }
        if (caps["ffmpeg"] as? Bool) == true { cliNames.append("ffmpeg") }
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

        menu.addItem(NSMenuItem.separator())

        let openItem = NSMenuItem(title: "Open Outlier Lab", action: #selector(openOutlierLab), keyEquivalent: "o")
        openItem.target = self
        menu.addItem(openItem)

        let verifyItem = NSMenuItem(title: "Verify Connection Now", action: #selector(verifyConnection), keyEquivalent: "v")
        verifyItem.target = self
        menu.addItem(verifyItem)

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

export function generateBridgeScript() {
  return `#!/usr/bin/env node
/**
 * Outlier Lab — Local Subscription Bridge (outlier-bridge.mjs)
 *
 * Connects your local CLI subscriptions (Codex CLI, Claude Code CLI, Gemini CLI, Ollama)
 * and optional ZeroDrive / ffmpeg video tools outbound over HTTPS to Outlier Lab.
 * Zero npm packages required (Node 18+).
 *
 * Usage:
 *   1-time 24/7 background + Menu Bar install:
 *     node outlier-bridge.mjs --server "https://outlier.aisimple.co" --pair "OL-XXXX-XXXX" --install
 *   Status / Restart / Uninstall:
 *     node ~/.outlier-lab/outlier-bridge.mjs --status
 *     node ~/.outlier-lab/outlier-bridge.mjs --restart
 *     node ~/.outlier-lab/outlier-bridge.mjs --uninstall
 *   Foreground debug mode:
 *     node outlier-bridge.mjs --server "https://outlier.aisimple.co" --pair "OL-XXXX-XXXX"
 */

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
const WHICH_BIN = IS_WIN ? 'where' : 'which';

const HOME_DIR = os.homedir();
const CONFIG_DIR = path.join(HOME_DIR, '.outlier-lab');
const INSTALLED_SCRIPT_PATH = path.join(CONFIG_DIR, 'outlier-bridge.mjs');
const CREDS_FILE = path.join(CONFIG_DIR, 'bridge.json');
const STATUS_FILE = path.join(CONFIG_DIR, 'bridge-status.json');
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
    else if (arg === '--restart') out.restart = true;
    else if (arg === '--uninstall') out.uninstall = true;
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
    if (!res.ok) return { available: false, models: [] };
    const data = await res.json();
    const models = Array.isArray(data?.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
    return { available: true, models };
  } catch {
    return { available: false, models: [] };
  }
}

async function detectZeroDrive() {
  const bin = (await findCommand('zd')) || (await findCommand('zerodrive'));
  return Boolean(bin);
}

async function scanCapabilities(ollamaUrl) {
  const [codex, claude, geminiCli, ollama, zerodrive, ffmpeg] = await Promise.all([
    commandExists('codex'),
    commandExists('claude'),
    commandExists('gemini'),
    detectOllama(ollamaUrl),
    detectZeroDrive(),
    commandExists('ffmpeg'),
  ]);
  return {
    codex,
    claude,
    gemini_cli: geminiCli,
    ollama: ollama.available,
    ollamaModels: ollama.models.slice(0, 20),
    zerodrive,
    ffmpeg,
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
  };
}

function detectedLabels(capabilities) {
  return Object.entries({
    'Codex CLI': capabilities.codex,
    'Claude Code CLI': capabilities.claude,
    'Gemini CLI': capabilities.gemini_cli,
    'Ollama': capabilities.ollama,
    'ZeroDrive CLI': capabilities.zerodrive,
    'ffmpeg': capabilities.ffmpeg,
  })
    .filter(([, ok]) => ok)
    .map(([name]) => name);
}

function runCliWithStdin(bin, cliArgs, inputText, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      cliArgs,
      {
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, PATH: ENHANCED_PATH },
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || stdout || err.message || 'CLI execution failed').trim();
          reject(new Error(detail.slice(0, 600)));
          return;
        }
        resolve(String(stdout || '').trim());
      }
    );
    if (child.stdin) {
      child.stdin.write(inputText);
      child.stdin.end();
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

async function executeJob(job, capabilities, ollamaUrl) {
  if (job?.jobType === 'zerodrive_upload') {
    return executeZeroDriveUpload(job, capabilities);
  }

  const started = Date.now();
  const provider = String(job.provider || 'bridge:codex');
  const prompt = String(job.prompt || '');
  const system = String(job.system || '');
  const model = String(job.model || '').trim();
  const combinedPrompt = system ? \`SYSTEM INSTRUCTIONS:\\n\${system}\\n\\nUSER REQUEST:\\n\${prompt}\` : prompt;

  if (provider === 'bridge:codex') {
    if (!capabilities.codex) throw new Error('codex CLI not found in PATH on this machine.');
    const cliArgs = ['exec', '--skip-git-repo-check'];
    if (model && /^[a-zA-Z0-9._:/-]+$/.test(model)) cliArgs.push('-m', model);
    cliArgs.push('-');
    const text = await runCliWithStdin('codex', cliArgs, combinedPrompt);
    return { text, engine: 'bridge:codex', latencyMs: Date.now() - started };
  }

  if (provider === 'bridge:claude') {
    if (!capabilities.claude) throw new Error('claude CLI not found in PATH on this machine.');
    const cliArgs = ['-p', '--output-format', 'text'];
    if (model && /^[a-zA-Z0-9._:/-]+$/.test(model)) cliArgs.push('--model', model);
    const text = await runCliWithStdin('claude', cliArgs, combinedPrompt);
    return { text, engine: 'bridge:claude', latencyMs: Date.now() - started };
  }

  if (provider === 'bridge:gemini' || provider === 'bridge:gemini_cli') {
    if (!capabilities.gemini_cli) throw new Error('gemini CLI not found in PATH on this machine.');
    const cliArgs = ['-p', combinedPrompt];
    if (model && /^[a-zA-Z0-9._:/-]+$/.test(model)) cliArgs.unshift('-m', model);
    const text = await runCliWithStdin('gemini', cliArgs, '');
    return { text, engine: 'bridge:gemini', latencyMs: Date.now() - started };
  }

  if (provider === 'bridge:ollama') {
    if (!capabilities.ollama) throw new Error(\`Ollama not reachable at \${ollamaUrl}\`);
    const chosenModel = model || (capabilities.ollamaModels && capabilities.ollamaModels[0]) || 'llama3.2';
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
    return true;
  } catch (err) {
    console.warn(\`   ⚠️  Menu Bar app build skipped (\${err.message.slice(0, 140)}); 24/7 daemon is still active.\`);
    return false;
  } finally {
    await fs.unlink(tmpSwift).catch(() => {});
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
  console.log('     Restart   : node ~/.outlier-lab/outlier-bridge.mjs --restart');
  console.log('     Uninstall : node ~/.outlier-lab/outlier-bridge.mjs --uninstall\\n');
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
  let stopped = false;

  const publish = (state, error = '') =>
    writeStatus({
      state,
      server,
      bridgeId,
      deviceName,
      capabilities,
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
      await publish('connected');

      const job = pollData?.job;
      if (job && job.jobId) {
        console.log(\`▶ [\${new Date().toLocaleTimeString()}] Running \${job.provider || job.jobType} job \${job.jobId}...\`);
        let payload;
        try {
          const result = await executeJob(job, capabilities, ollamaUrl);
          jobsCompleted += 1;
          lastJobAt = Date.now();
          console.log(\`✓ [\${new Date().toLocaleTimeString()}] Completed via \${result.engine} in \${result.latencyMs}ms\`);
          payload = { jobId: job.jobId, ok: true, ...result };
        } catch (err) {
          console.error(\`✗ [\${new Date().toLocaleTimeString()}] Failed: \${err.message}\`);
          payload = { jobId: job.jobId, ok: false, error: err.message };
        }
        await publish('connected');
        await fetch(\`\${server}/api/bridge/result\`, {
          method: 'POST',
          headers: authHeaders(token, { 'Content-Type': 'application/json' }),
          body: JSON.stringify(payload),
        });
      }
    } catch (err) {
      if (!stopped) {
        errorStreak = Math.min(errorStreak + 1, 5);
        const baseDelay = Math.min(15000, 1500 * Math.pow(2, errorStreak - 1));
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
  console.log(\`[\${new Date().toISOString()}] ⚡ Outlier Lab Bridge Daemon started (ID: \${creds.bridgeId}, Server: \${server})\`);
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
  if (args.status) return runStatus();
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

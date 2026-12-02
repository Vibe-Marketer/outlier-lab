// Generates the self-contained, zero-dependency local bridge daemon (outlier-bridge.mjs)
// Users run this on their own machine to connect local CLI subscriptions (codex, claude, gemini, ollama)
// plus optional ZeroDrive / ffmpeg local video handoff outbound over HTTPS to Outlier Lab.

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
 *   node outlier-bridge.mjs --server "https://outlier.aisimple.co" --pair "OL-XXXX-XXXX"
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--server' && argv[i + 1]) out.server = argv[++i];
    else if (arg === '--pair' && argv[i + 1]) out.pair = argv[++i];
    else if (arg === '--name' && argv[i + 1]) out.name = argv[++i];
    else if (arg === '--ollama-url' && argv[i + 1]) out.ollamaUrl = argv[++i];
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const SERVER = (args.server || process.env.OUTLIER_BRIDGE_SERVER || '').replace(/\\/+$/, '');
const PAIR_CODE = (args.pair || process.env.OUTLIER_BRIDGE_PAIR || '').trim().toUpperCase();
const DEVICE_NAME = (args.name || os.hostname() || 'Local Machine').slice(0, 80);
const OLLAMA_URL = (args.ollamaUrl || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\\/+$/, '');

if (!SERVER || !/^https?:\\/\\//i.test(SERVER)) {
  console.error('Error: Provide --server "https://outlier.aisimple.co"');
  process.exit(1);
}
if (!PAIR_CODE) {
  console.error('Error: Provide --pair "OL-XXXX-XXXX" generated in Settings -> AI Engine & Bridge');
  process.exit(1);
}

const IS_WIN = process.platform === 'win32';
const WHICH_BIN = IS_WIN ? 'where' : 'which';

async function findCommand(bin) {
  try {
    const { stdout } = await execFileAsync(WHICH_BIN, [bin], { timeout: 4000 });
    const first = String(stdout || '').trim().split(/\\r?\\n/)[0];
    return first ? first.trim() : '';
  } catch {
    return '';
  }
}

async function commandExists(bin) {
  return Boolean(await findCommand(bin));
}

async function detectOllama() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const res = await fetch(\`\${OLLAMA_URL}/api/tags\`, { signal: controller.signal });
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

async function scanCapabilities() {
  const [codex, claude, geminiCli, ollama, zerodrive, ffmpeg] = await Promise.all([
    commandExists('codex'),
    commandExists('claude'),
    commandExists('gemini'),
    detectOllama(),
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

function runCliWithStdin(bin, cliArgs, inputText, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      bin,
      cliArgs,
      {
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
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
    { timeout: 120000, maxBuffer: 2 * 1024 * 1024 }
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

async function executeJob(job, capabilities) {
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
    if (!capabilities.ollama) throw new Error(\`Ollama not reachable at \${OLLAMA_URL}\`);
    const chosenModel = model || (capabilities.ollamaModels && capabilities.ollamaModels[0]) || 'llama3.2';
    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: prompt });
    const res = await fetch(\`\${OLLAMA_URL}/v1/chat/completions\`, {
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

async function main() {
  console.log('\\n⚡ Outlier Lab Local Subscription Bridge');
  console.log(\`   Server : \${SERVER}\`);
  console.log(\`   Device : \${DEVICE_NAME}\`);
  console.log('   Scanning local CLIs (codex, claude, gemini, ollama, zerodrive, ffmpeg)...');

  let capabilities = await scanCapabilities();
  const detected = Object.entries({
    'Codex CLI': capabilities.codex,
    'Claude Code CLI': capabilities.claude,
    'Gemini CLI': capabilities.gemini_cli,
    'Ollama': capabilities.ollama,
    'ZeroDrive CLI': capabilities.zerodrive,
    'ffmpeg': capabilities.ffmpeg,
  })
    .filter(([, ok]) => ok)
    .map(([name]) => name);

  console.log(\`   Found  : \${detected.length ? detected.join(', ') : 'None yet (install codex, claude, gemini, or ollama)'}\`);

  const regRes = await fetch(\`\${SERVER}/api/bridge/register\`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairCode: PAIR_CODE,
      deviceName: DEVICE_NAME,
      capabilities,
    }),
  });
  const regData = await regRes.json().catch(() => ({}));
  if (!regRes.ok || !regData.ok || !regData.token) {
    console.error(\`\\n❌ Pairing failed: \${regData.message || regRes.statusText}\`);
    process.exit(1);
  }

  const { bridgeId, token } = regData;
  console.log(\`\\n✅ Bridge connected! (ID: \${bridgeId})\`);
  console.log('   Keep this terminal open. Requests from Outlier Lab will run locally through your subscriptions.');
  console.log('   Press Ctrl+C to disconnect.\\n');

  let scanCounter = 0;
  let errorStreak = 0;
  let stopped = false;

  const cleanup = async () => {
    if (stopped) return;
    stopped = true;
    console.log('\\nDisconnecting bridge...');
    try {
      await fetch(\`\${SERVER}/api/bridge/devices/\${encodeURIComponent(bridgeId)}\`, {
        method: 'DELETE',
        headers: authHeaders(token),
      });
    } catch {}
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  while (!stopped) {
    try {
      scanCounter += 1;
      if (scanCounter % 8 === 0) {
        capabilities = await scanCapabilities();
      }
      const pollRes = await fetch(\`\${SERVER}/api/bridge/poll\`, {
        method: 'POST',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ capabilities }),
      });

      if (pollRes.status === 401 || pollRes.status === 404) {
        console.error('❌ Bridge session was disconnected from the app UI. Re-pair to reconnect.');
        process.exit(1);
      }
      if (!pollRes.ok) {
        throw new Error(\`HTTP \${pollRes.status} \${pollRes.statusText}\`);
      }

      const pollData = await pollRes.json().catch(() => ({}));
      if (pollData?.disconnected) {
        console.error('❌ Bridge session was disconnected from the app UI. Re-pair to reconnect.');
        process.exit(1);
      }

      errorStreak = 0;
      const job = pollData?.job;
      if (job && job.jobId) {
        console.log(\`▶ [\${new Date().toLocaleTimeString()}] Running \${job.provider || job.jobType} job \${job.jobId}...\`);
        let payload;
        try {
          const result = await executeJob(job, capabilities);
          console.log(\`✓ [\${new Date().toLocaleTimeString()}] Completed via \${result.engine} in \${result.latencyMs}ms\`);
          payload = { jobId: job.jobId, ok: true, ...result };
        } catch (err) {
          console.error(\`✗ [\${new Date().toLocaleTimeString()}] Failed: \${err.message}\`);
          payload = { jobId: job.jobId, ok: false, error: err.message };
        }
        await fetch(\`\${SERVER}/api/bridge/result\`, {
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
        console.warn(\`⚠ Poll retry in \${(waitMs / 1000).toFixed(1)}s: \${err.message}\`);
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
}

main().catch((err) => {
  console.error('Bridge error:', err.message);
  process.exit(1);
});
`;
}

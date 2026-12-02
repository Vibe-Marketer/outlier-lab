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
      if (!s || /^DEFAULT\\s/i.test(s)) continue;
      const clean = s.startsWith('*') ? s.slice(1).trim() : s;
      const parts = clean.split(/\\s{2,}/);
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

async function scanCapabilities() {
  const [codex, claude, geminiCli, ollama, aside, zerodrive, ffmpeg] = await Promise.all([
    commandExists('codex'),
    commandExists('claude'),
    commandExists('gemini'),
    detectOllama(),
    detectAside(),
    detectZeroDrive(),
    commandExists('ffmpeg'),
  ]);
  return {
    codex,
    claude,
    gemini_cli: geminiCli,
    ollama: ollama.available,
    ollamaModels: ollama.models.slice(0, 20),
    ollamaVisionModels: ollama.visionModels.slice(0, 10),
    aside: aside.available,
    asideProfiles: aside.profiles,
    asideHosts: aside.hosts,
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

async function executeAsideJob(job, capabilities) {
  const started = Date.now();
  const asideInfo = await detectAside();
  if (!asideInfo.available || !asideInfo.bin) {
    throw new Error('Aside CLI not found on this machine. Install Aside CLI to route aistudio.google.com Watch+Listen.');
  }
  const p = job?.payload && typeof job.payload === 'object' ? job.payload : {};
  let videoPath = String(p.videoPath || '').trim();
  let tempVideo = '';
  try {
    if (videoPath) {
      try {
        await fs.access(videoPath);
      } catch {
        videoPath = '';
      }
    }
    if (!videoPath && p.videoDownloadUrl && /^https?:\\/\\//i.test(String(p.videoDownloadUrl))) {
      const res = await fetch(String(p.videoDownloadUrl));
      if (!res.ok) throw new Error(\`Could not download video for Aside analysis (HTTP \${res.status})\`);
      const buf = Buffer.from(await res.arrayBuffer());
      tempVideo = path.join(os.tmpdir(), \`outlier-aside-\${Date.now()}.mp4\`);
      await fs.writeFile(tempVideo, buf);
      videoPath = tempVideo;
    }

    const asideHost = String(p.asideHost || '').trim();
    const asideProfile = String(p.asideProfile || '').trim();
    const aiModel = String(p.aiStudioModel || job.model || 'gemini-2.5-pro').trim();
    const instruction =
      String(p.instruction || '').trim() ||
      (videoPath
        ? \`Open https://aistudio.google.com/prompts/new_chat, select \${aiModel}, upload \${videoPath}, send this prompt and return ONLY the raw JSON response: \${job.prompt || ''}\`
        : \`Confirm Aside Browser is reachable for Outlier Lab and reply concisely to: \${job.prompt || 'ping'}\`);

    const cliArgs = [];
    if (asideHost && asideHost !== 'auto' && asideHost !== 'default') {
      cliArgs.push('--host', asideHost);
    }
    if (asideProfile) {
      cliArgs.push('--profile', asideProfile);
    }
    cliArgs.push('exec', '--json', '--permission', 'full-access', '--timeout', '240s', instruction);

    const { stdout, stderr } = await execFileAsync(asideInfo.bin, cliArgs, {
      timeout: 265000,
      maxBuffer: 12 * 1024 * 1024,
      windowsHide: true,
    });
    const text = String(stdout || stderr || '').trim();
    return {
      text,
      engine: \`bridge:aside_gemini (\${aiModel} on \${DEVICE_NAME})\`,
      latencyMs: Date.now() - started,
      data: {
        watchedVideo: Boolean(videoPath),
        listenedAudio: Boolean(videoPath),
        deviceName: DEVICE_NAME,
        asideHost: asideHost || 'local',
        asideProfile,
        aiStudioModel: aiModel,
      },
    };
  } finally {
    if (tempVideo) {
      await fs.unlink(tempVideo).catch(() => {});
    }
  }
}

async function executeJob(job, capabilities) {
  if (job?.jobType === 'zerodrive_upload') {
    return executeZeroDriveUpload(job, capabilities);
  }
  if (job?.jobType === 'aside_video_analyze' || job?.provider === 'bridge:aside_gemini') {
    return executeAsideJob(job, capabilities);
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
    const imgs = Array.isArray(job?.payload?.imagePaths) ? job.payload.imagePaths.slice(0, 8) : [];
    for (const imgPath of imgs) {
      if (typeof imgPath === 'string' && imgPath.trim()) cliArgs.push('-i', imgPath.trim());
    }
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
    const imagesB64 = Array.isArray(job?.payload?.imagesBase64) ? job.payload.imagesBase64.slice(0, 6) : [];
    const chosenModel =
      model ||
      (imagesB64.length && capabilities.ollamaVisionModels && capabilities.ollamaVisionModels[0]) ||
      (capabilities.ollamaModels && capabilities.ollamaModels[0]) ||
      'llama3.2';
    if (imagesB64.length) {
      const messages = [];
      if (system) messages.push({ role: 'system', content: system });
      messages.push({ role: 'user', content: prompt, images: imagesB64 });
      const res = await fetch(\`\${OLLAMA_URL}/api/chat\`, {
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
  console.log('   Scanning local CLIs (aside, codex, claude, gemini, ollama, zerodrive, ffmpeg)...');

  let capabilities = await scanCapabilities();
  const detected = Object.entries({
    'Aside Browser (AI Studio Watch+Listen)': capabilities.aside,
    'Codex CLI': capabilities.codex,
    'Claude Code CLI': capabilities.claude,
    'Gemini CLI': capabilities.gemini_cli,
    'Ollama': capabilities.ollama,
    'Ollama Vision': Boolean(capabilities.ollamaVisionModels && capabilities.ollamaVisionModels.length),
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

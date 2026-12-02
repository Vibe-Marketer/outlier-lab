import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('serverless key changes fail closed without durable Firebase storage', () => {
  const env = { ...process.env, VERCEL: '1' };
  for (const key of ['FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) delete env[key];
  const code = `import {saveAiConfig} from './ai-router.js';
    try { await saveAiConfig({apiKeys:{openai:'test-key'}}); process.exit(2); }
    catch(e) { if (!e.message.includes('Cloud key storage is not configured')) throw e; }
    try { await saveAiConfig({clearKeys:['openai']}); process.exit(3); }
    catch(e) { if (!e.message.includes('Cloud key storage is not configured')) throw e; }`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

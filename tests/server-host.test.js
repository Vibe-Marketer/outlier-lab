import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

function getListenArgs(overrides = {}) {
  const env = { ...process.env, ...overrides };
  for (const key of ['HOST', 'VERCEL']) {
    if (!(key in overrides)) delete env[key];
  }
  const code = `
    import express from 'express';
    import path from 'node:path';
    express.application.listen = (...args) => console.log(JSON.stringify(args.slice(0, 2)));
    process.argv[1] = path.resolve('server.js');
    await import('./server.js');
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: new URL('..', import.meta.url), env, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

test('direct server defaults to the IPv4 loopback address', () => {
  assert.deepEqual(JSON.parse(getListenArgs({ PORT: '43219' })), [43219, '127.0.0.1']);
});

test('direct server honors an explicit HOST override', () => {
  assert.deepEqual(JSON.parse(getListenArgs({ PORT: '43219', HOST: '0.0.0.0' })), [43219, '0.0.0.0']);
});

test('Vercel never starts a direct listener', () => {
  assert.equal(getListenArgs({ VERCEL: '1', HOST: '0.0.0.0' }), '');
});

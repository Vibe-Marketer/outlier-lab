import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('bridge pairing rejects nonmembers before creating a code and allows members', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlier-pair-test-'));
  try {
    for (const file of fs.readdirSync(process.cwd()).filter(f => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) fs.copyFileSync(file, path.join(dir, file));
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));
    const code = `
      import assert from 'node:assert/strict'; import fs from 'node:fs/promises';
      import app from './server.js'; import {putWorkspaceMembersDoc} from './bridge-store.js';
      await putWorkspaceMembersDoc('pair_test_team',{members:[{uid:'member_uid',email:'member@example.test',role:'editor'}]});
      const realFetch=globalThis.fetch; let uid='other_uid', email='other@example.test', emailVerified=true;
      globalThis.fetch=async(url,opts)=>String(url).includes('identitytoolkit.googleapis.com') ? Response.json({users:[{localId:uid,email,emailVerified}]}) : realFetch(url,opts);
      const server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
      const origin='http://127.0.0.1:'+server.address().port;
      async function pair(){const r=await realFetch(origin+'/api/bridge/pair',{method:'POST',headers:{'content-type':'application/json','x-firebase-id-token':'x'.repeat(48)},body:JSON.stringify({workspaceId:'pair_test_team',deviceLabel:'Test'})});return [r.status,await r.json(),r.headers.get('cache-control')];}
      try {
        let [status,body,cache]=await pair(); assert.equal(status,403); assert.equal(body.code,'not_workspace_member'); assert.match(cache,/no-store/);
        await assert.rejects(fs.access('.cache/bridge-state.json'));
        email='member@example.test';
        for (const bad of [false, null, 'true']) { emailVerified=bad; [status,body]=await pair(); assert.equal(status,403); assert.equal(body.code,'not_workspace_member'); }
        await assert.rejects(fs.access('.cache/bridge-state.json'));
        emailVerified=true; [status,body]=await pair(); assert.equal(status,403); assert.equal(body.code,'not_workspace_member');
        await assert.rejects(fs.access('.cache/bridge-state.json'));
        uid='member_uid'; [status,body]=await pair(); assert.equal(status,200); assert.equal(body.ok,true); assert.ok(body.code);
        emailVerified=false; [status,body]=await pair(); assert.equal(status,200); assert.equal(body.ok,true);
        const state=JSON.parse(await fs.readFile('.cache/bridge-state.json','utf8')); assert.equal(Object.keys(state.pairings).length,2);
      } finally {globalThis.fetch=realFetch;await new Promise(r=>server.close(r));}
    `;
    const env = { PATH: process.env.PATH, HOME: dir };
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('bridge pairing denies anonymous requests on Vercel', () => {
  const code = `
    import assert from 'node:assert/strict'; import app from './server.js';
    const server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
    try {const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/bridge/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({workspaceId:'pair_test_team'})});assert.equal(r.status,401);assert.equal((await r.json()).code,'unauthenticated');}
    finally {await new Promise(r=>server.close(r));}
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: process.cwd(), env: { PATH: process.env.PATH, VERCEL: '1' }, encoding: 'utf8', timeout: 30000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test('Clerk caller exposes only an explicitly verified primary email', async () => {
  const {resolveClerkIdentity} = await import('../server.js');
  const client = (status, address = 'Member@Example.test') => ({users:{getUser:async()=>({
    primaryEmailAddressId:'primary', emailAddresses:[
      {id:'primary',emailAddress:address,verification:{status}},
      {id:'secondary',emailAddress:'owner@example.test',verification:{status:'verified'}},
    ],
  })}});
  assert.deepEqual(await resolveClerkIdentity(client('verified'), 'verified_case'), {email:'member@example.test',emailVerified:true});
  assert.deepEqual(await resolveClerkIdentity(client('unverified'), 'unverified_case'), {email:'',emailVerified:false});
  assert.deepEqual(await resolveClerkIdentity(client('verified', ''), 'empty_case'), {email:'',emailVerified:false});
  assert.deepEqual(await resolveClerkIdentity({users:{getUser:async()=>{throw Error('outage');}}}, 'outage_case'), {email:'',emailVerified:false});
});

test('Firebase caller exposes only an explicitly verified email', async () => {
  const {verifyFirebaseIdToken} = await import('../server.js');
  const original = globalThis.fetch;
  let user = {localId:'firebase_uid',email:'Person@Example.test',emailVerified:true};
  globalThis.fetch = async () => Response.json({users:[user]});
  try {
    assert.deepEqual(await verifyFirebaseIdToken('x'.repeat(48)), {userId:'firebase_uid',email:'person@example.test',emailVerified:true,provider:'firebase'});
    for (const bad of [false, null, 'true', undefined]) {
      user = {localId:'firebase_uid',email:'Person@Example.test',emailVerified:bad};
      assert.deepEqual(await verifyFirebaseIdToken('x'.repeat(48)), {userId:'firebase_uid',email:'',emailVerified:false,provider:'firebase'});
    }
    user = {localId:'firebase_uid',email:'',emailVerified:true};
    assert.deepEqual(await verifyFirebaseIdToken('x'.repeat(48)), {userId:'firebase_uid',email:'',emailVerified:false,provider:'firebase'});
  } finally {globalThis.fetch = original;}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function runIsolated(code, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'outlier-video-test-'));
  try {
    for (const file of fs.readdirSync(process.cwd()).filter(f => f.endsWith('.js') || f === 'package.json' || f === 'firebase-applet-config.json')) fs.copyFileSync(file, path.join(dir, file));
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(dir, 'node_modules'));
    const clean = { PATH: process.env.PATH, HOME: dir, VIDEO_CREDENTIALS_ENCRYPTION_KEY: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE', ...env };
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, env: clean, encoding: 'utf8', timeout: 30000 });
    assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test('local team API: encrypt, mask, resolve providers, clear, and reject cross-scope and CSRF', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import fs from 'node:fs/promises';
    import app from './server.js'; import { fetchSingleVideo } from './video-extractor.js';
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const request = async (url, data, options={}) => { const r = await fetch(origin+url, { method:data ? 'POST':'GET', headers: { ...(data ? {'content-type':'application/json', origin} : {}), ...options }, ...(data ? {body:JSON.stringify(data)} : {}) }); return [r.status, await r.json()]; };
    try {
      let [status] = await request('/api/video-providers?workspace=another'); assert.equal(status, 403);
      [status] = await request('/api/video-providers', {workspaceId:'aisimple', workspace:'another', provider:'apify', action:'save', value:'bad'}); assert.equal(status,403);
      [status] = await request('/api/video-providers', {provider:'apify', action:'save', value:'bad'}, {origin:'https://evil.test'}); assert.equal(status,403);
      for (const [provider,value] of [['tokscript','test-ts-super-secret'],['apify','test-ap-super-secret']]) {
        let [st,body] = await request('/api/video-providers',{workspaceId:'aisimple', provider,action:'save',value}); assert.equal(st,200); assert.ok(!JSON.stringify(body).includes(value));
        const onDisk=await fs.readFile('.cache/video-provider-keys/'+provider+'.json','utf8'); assert.ok(!onDisk.includes(value));
      }
      let [st,body] = await request('/api/video-providers?workspace=aisimple'); assert.equal(st,200); assert.equal(body.providers.tokscript.source,'saved'); assert.equal(body.providers.apify.masked,'••••••••'); assert.ok(!JSON.stringify(body).includes('super-secret'));
      const realFetch=globalThis.fetch, seen=[];
      globalThis.fetch=async (url,opts={}) => {
        if(String(url).includes('api.tokscript.com')) { seen.push(opts.headers.Authorization); const p=JSON.parse(opts.body); if(p.method==='notifications/initialized') return new Response('',{status:202}); const result=p.method==='initialize'?{protocolVersion:'2025-03-26'}:{structuredContent:{}}; return new Response(JSON.stringify({jsonrpc:'2.0',id:p.id,result})); }
        if(String(url).includes('api.apify.com')) { seen.push(opts.headers.Authorization); return Response.json([{caption:'hello',ownerUsername:'creator'}]); }
        return realFetch(url,opts);
      };
      await fetchSingleVideo('https://www.instagram.com/reel/abcdefg/', {useTeamCredentials:true}); globalThis.fetch=realFetch;
      assert.ok(seen.includes('Bearer test-ts-super-secret')); assert.ok(seen.includes('Bearer test-ap-super-secret'));
      [st] = await request('/api/video-providers',{provider:'tokscript',action:'clear'}); assert.equal(st,200);
      [st,body] = await request('/api/video-providers'); assert.equal(body.providers.tokscript.source,'none'); assert.equal(body.providers.apify.source,'saved');
      [st,body] = await request('/api/videos/analyze',{workspaceId:'other',url:'https://www.instagram.com/reel/abcdefg/',transcript:'manual text',autoFetch:false}); assert.equal(st,200); assert.equal(body.video.transcript,'manual text');
      [st,body] = await request('/api/videos/transcribe',{workspaceId:'other',url:'https://www.instagram.com/reel/abcdefg/',transcript:'updated manual',reanalyze:false}); assert.equal(st,200); assert.equal(body.video.transcript,'updated manual');
    } finally { await new Promise(r => server.close(r)); }
  `);
});

test('Vercel rejects unverified Firebase or bridge headers and refuses non-durable saves', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import app from './server.js'; import {updateVideoProvider,videoKeyStorageStatus} from './bridge-store.js';
    assert.equal(videoKeyStorageStatus().durable,false);
    await assert.rejects(updateVideoProvider('apify','save','secret'));
    await assert.rejects(updateVideoProvider('apify','clear'));
    const server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
    try { const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/video-providers',{headers:{'x-firebase-id-token':'fake','x-bridge-token':'a'.repeat(64)}}); assert.equal(r.status,401); } finally { await new Promise(r=>server.close(r)); }
  `, { VERCEL:'1' });
});

test('a changed encryption key fails closed rather than falling back to environment', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import {updateVideoProvider,videoProviderInfo} from './bridge-store.js';
    await updateVideoProvider('apify','save','saved-secret'); process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY='AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI'; process.env.APIFY_TOKEN='env-secret';
    await assert.rejects(videoProviderInfo('apify'), /cannot be decrypted/);
  `);
});

test('Vercel uses durable Firestore documents and never masks read or write failures with env', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import crypto from 'node:crypto';
    const {privateKey} = crypto.generateKeyPairSync('rsa', {modulusLength:2048});
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON=JSON.stringify({client_email:'test@example.test',private_key:privateKey.export({type:'pkcs8',format:'pem'}),project_id:'test'});
    process.env.APIFY_TOKEN='environment-token';
    const docs=new Map(); let fail=false;
    globalThis.fetch=async (url,opts={}) => {
      url=String(url); if(url.includes('oauth2.googleapis.com/token')) return Response.json({access_token:'mock-token',expires_in:3600});
      if(!url.includes('firestore.googleapis.com')) throw Error('unexpected network');
      if(fail) return new Response('unavailable',{status:503});
      if(opts.method==='PATCH') { docs.set(url,JSON.parse(opts.body)); return Response.json({}); }
      return docs.has(url) ? Response.json(docs.get(url)) : new Response('',{status:404});
    };
    const {updateVideoProvider,videoProviderInfo,videoKeyStorageStatus}=await import('./bridge-store.js');
    assert.equal(videoKeyStorageStatus().durable,true);
    assert.equal((await videoProviderInfo('apify')).source,'env');
    delete process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY; assert.equal((await videoProviderInfo('apify')).source,'env');
    process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY='AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE';
    await updateVideoProvider('apify','save','saved-sensitive-token');
    assert.ok(!JSON.stringify([...docs]).includes('saved-sensitive-token'));
    assert.equal((await videoProviderInfo('apify')).key,'saved-sensitive-token');
    delete process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY; await assert.rejects(videoProviderInfo('apify'));
    process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY='invalid'; await assert.rejects(videoProviderInfo('apify'));
    process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY='AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE';
    const apify=[...docs.keys()].find(k=>k.endsWith('aisimple_apify'));
    const original=docs.get(apify); docs.set(apify,{}); await assert.rejects(videoProviderInfo('apify')); docs.set(apify,original);
    docs.set(apify.replace('aisimple_apify','aisimple_tokscript'),docs.get(apify));
    await assert.rejects(videoProviderInfo('tokscript'), /cannot be decrypted/);
    fail=true; await assert.rejects(videoProviderInfo('apify')); await assert.rejects(updateVideoProvider('apify','clear'));
    fail=false; await updateVideoProvider('apify','clear'); assert.equal((await videoProviderInfo('apify')).key,'environment-token');
  `, { VERCEL:'1' });
});

test('weak or malformed encryption keys disable management', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import {videoKeyStorageStatus,updateVideoProvider} from './bridge-store.js';
    assert.equal(videoKeyStorageStatus().durable,false); await assert.rejects(updateVideoProvider('apify','save','secret'));
  `, { VIDEO_CREDENTIALS_ENCRYPTION_KEY:'short' });
});

test('video authorization requires a trusted verified primary Clerk identity', async () => {
  const {isApprovedVideoTeamRequest} = await import('../auth.js');
  const req = new Request('https://outlier.aisimple.co/api/video-providers');
  const mk = (email, verified = true, authenticated = true) => ({
    authenticateRequest: async (_req, opts) => {
      assert.equal(opts.acceptsToken, 'session_token');
      assert.equal(opts.issuer, 'https://clerk.life.aisimple.co');
      return {isAuthenticated:authenticated, toAuth:()=>({userId:'user_1'})};
    },
    users:{getUser:async()=>({primaryEmailAddressId:'primary', emailAddresses:[{id:'primary',emailAddress:email,verification:{status:verified?'verified':'unverified'}},{id:'secondary',emailAddress:'andrew@aisimple.co',verification:{status:'verified'}}]})},
  });
  assert.equal(await isApprovedVideoTeamRequest(mk('ANDREW@AISIMPLE.CO'),req),true);
  assert.equal(await isApprovedVideoTeamRequest(mk('andrew@aisimple.co',false),req),false);
  assert.equal(await isApprovedVideoTeamRequest(mk('unapproved@example.com'),req),false);
  assert.equal(await isApprovedVideoTeamRequest(mk('andrew@aisimple.co',true,false),req),false);
  assert.equal(await isApprovedVideoTeamRequest({authenticateRequest:async()=>{throw Error('outage');}},req),false);
});

test('one broken provider returns isolated status and remains recoverable by replace or clear', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import fs from 'node:fs/promises'; import app from './server.js';
    const server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
    const origin='http://127.0.0.1:'+server.address().port;
    const req=async(data)=>{const r=await fetch(origin+'/api/video-providers',data?{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(data)}:{}); return [r.status,await r.json()];};
    try {
      await req({provider:'tokscript',action:'save',value:'old-team-secret'});
      await req({provider:'apify',action:'save',value:'old-apify-secret'});
      process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY='AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI';
      await req({provider:'apify',action:'save',value:'new-apify-secret'});
      let [st,body]=await req(); assert.equal(st,200); assert.equal(body.ok,true);
      assert.equal(body.providers.tokscript.source,'error'); assert.equal(body.providers.apify.source,'saved');
      assert.ok(!JSON.stringify(body).includes('old-team-secret')); assert.ok(!JSON.stringify(body).includes('decrypt'));
      [st]=await req({provider:'tokscript',action:'save',value:'replacement'}); assert.equal(st,200);
      [st,body]=await req(); assert.equal(body.providers.tokscript.source,'saved');
      await fs.writeFile('.cache/video-provider-keys/tokscript.json','not-json sensitive-private-detail');
      [st,body]=await req(); assert.equal(st,200); assert.equal(body.providers.tokscript.source,'error'); assert.equal(body.providers.apify.source,'saved'); assert.ok(!JSON.stringify(body).includes('sensitive-private-detail'));
      [st]=await req({provider:'tokscript',action:'clear'}); assert.equal(st,200);
      [st,body]=await req(); assert.equal(body.providers.tokscript.source,'none');
    } finally { await new Promise(r=>server.close(r)); }
  `);
});

test('provider failures preserve other provider results and redact storage details', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import fs from 'node:fs/promises';
    import {updateVideoProvider} from './bridge-store.js'; import {fetchSingleVideo} from './video-extractor.js';
    await updateVideoProvider('tokscript','save','ts-token'); await updateVideoProvider('apify','save','ap-token');
    globalThis.fetch=async(url,opts={})=>{
      if(String(url).includes('api.tokscript.com')) {const p=JSON.parse(opts.body);if(p.method==='notifications/initialized')return new Response('',{status:202});return Response.json({id:p.id,result:p.method==='initialize'?{}:{structuredContent:{caption:'tok caption'}}});}
      if(String(url).includes('api.apify.com')) return Response.json([{caption:'apify caption',ownerUsername:'creator'}]);
      throw Error('unexpected network');
    };
    await fs.writeFile('.cache/video-provider-keys/tokscript.json','sensitive-private-detail');
    let result=await fetchSingleVideo('https://www.instagram.com/reel/abcdefg/',{useTeamCredentials:true});
    assert.equal(result.caption,'apify caption'); assert.match(result.fetchDiagnostics,/TokScript credential unavailable/); assert.ok(!JSON.stringify(result).includes('sensitive-private-detail'));
    await updateVideoProvider('tokscript','save','ts-token');
    await fs.writeFile('.cache/video-provider-keys/apify.json','another-secret-error');
    result=await fetchSingleVideo('https://www.instagram.com/reel/abcdefg/',{useTeamCredentials:true});
    assert.equal(result.caption,'tok caption'); assert.match(result.fetchDiagnostics,/Apify credential unavailable/); assert.ok(!JSON.stringify(result).includes('another-secret-error'));
  `);
});

test('other or unscoped workflows retain environment fallback without using managed credentials', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import app from './server.js'; import {updateVideoProvider} from './bridge-store.js';
    await updateVideoProvider('tokscript','save','team-ts'); await updateVideoProvider('apify','save','team-ap');
    process.env.APIFY_TOKEN='fallback-secret'; process.env.TOKSCRIPT_API_KEY='fallback-ts';
    const server=app.listen(0,'127.0.0.1'); await new Promise(r=>server.once('listening',r));
    const origin='http://127.0.0.1:'+server.address().port,realFetch=globalThis.fetch,seen=[];
    globalThis.fetch=async(url,opts={})=>{
      if(String(url).includes('api.tokscript.com')) {seen.push(opts.headers.Authorization);const p=JSON.parse(opts.body);if(p.method==='notifications/initialized')return new Response('',{status:202});return Response.json({id:p.id,result:p.method==='initialize'?{}:{structuredContent:{}}});}
      if(String(url).includes('api.apify.com')) {seen.push(opts.headers.Authorization);return Response.json([{caption:'found caption'}]);}
      return realFetch(url,opts);
    };
    const req=async(path,data,originHeader=origin)=>{const r=await realFetch(origin+path,{method:'POST',headers:{origin:originHeader,'content-type':'application/json'},body:JSON.stringify(data)});return [r.status,await r.json()];};
    try {
      for(const scope of [{workspace:'other'}, {}]) {
        seen.length=0;const [st]=await req('/api/videos/analyze',{...scope,url:'https://www.instagram.com/reel/abcdefg/'}); assert.equal(st,200); assert.deepEqual(seen,['Bearer fallback-ts','Bearer fallback-ts','Bearer fallback-ts','Bearer fallback-secret']);
      }
      seen.length=0; let [st]=await req('/api/videos/analyze',{workspace:'aisimple',workspaceId:'other',url:'https://www.instagram.com/reel/abcdefg/'});assert.equal(st,200);assert.deepEqual(seen,[]);
      seen.length=0; [st]=await req('/api/videos/transcribe',{workspace:'other',url:'https://www.instagram.com/reel/abcdefg/',reanalyze:false});assert.equal(st,200);assert.deepEqual(seen,['Bearer fallback-ts','Bearer fallback-ts','Bearer fallback-ts','Bearer fallback-secret']);
      seen.length=0; [st]=await req('/api/videos/analyze',{workspace:'aisimple',url:'https://www.instagram.com/reel/abcdefg/'},'https://evil.test');assert.equal(st,200);assert.deepEqual(seen,[]);
      seen.length=0; [st]=await req('/api/videos/analyze',{workspace:'aisimple',url:'https://www.instagram.com/reel/abcdefg/'});assert.equal(st,200);assert.ok(seen.includes('Bearer team-ts'));assert.ok(seen.includes('Bearer team-ap'));
    } finally {globalThis.fetch=realFetch;await new Promise(r=>server.close(r));}
  `);
});

test('missing or invalid keys never switch an existing saved credential to an environment account', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import fs from 'node:fs/promises'; import {updateVideoProvider,videoProviderInfo} from './bridge-store.js';
    process.env.APIFY_TOKEN='paid-env-account';
    delete process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY;
    assert.equal((await videoProviderInfo('apify')).source,'env'); // confirmed absent on fresh local store
    process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY='AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE';
    await updateVideoProvider('apify','save','saved-account');
    for(const key of ['', 'invalid']) {process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY=key;await assert.rejects(videoProviderInfo('apify'));}
    for (const invalid of ['{}','null','false']) { await fs.writeFile('.cache/video-provider-keys/apify.json',invalid); await assert.rejects(videoProviderInfo('apify')); }
  `);
  runIsolated(`
    import assert from 'node:assert/strict'; import {videoProviderInfo} from './bridge-store.js';
    process.env.APIFY_TOKEN='paid-env-account'; delete process.env.VIDEO_CREDENTIALS_ENCRYPTION_KEY;
    await assert.rejects(videoProviderInfo('apify'),/cannot be checked/);
  `,{VERCEL:'1'});
});

test('explicit env-only mode supports legacy Vercel without Firestore and disables managed writes', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import {videoProviderInfo,updateVideoProvider,videoKeyStorageStatus} from './bridge-store.js';
    import {fetchSingleVideo} from './video-extractor.js';
    process.env.TOKSCRIPT_API_KEY='legacy-ts'; process.env.APIFY_TOKEN='legacy-ap';
    assert.equal(videoKeyStorageStatus().mode,'env-only'); assert.equal(videoKeyStorageStatus().durable,false);
    assert.match(videoKeyStorageStatus().reason,/Environment-only/); await assert.rejects(updateVideoProvider('apify','save','replacement'));
    assert.equal((await videoProviderInfo('apify')).key,'legacy-ap');
    const seen=[];globalThis.fetch=async(url,opts={})=>{
      if(String(url).includes('api.tokscript.com')){seen.push(opts.headers.Authorization);const p=JSON.parse(opts.body);if(p.method==='notifications/initialized')return new Response('',{status:202});return Response.json({id:p.id,result:p.method==='initialize'?{}:{structuredContent:{}}});}
      if(String(url).includes('api.apify.com')){seen.push(opts.headers.Authorization);return Response.json([{caption:'legacy result'}]);}throw Error('unexpected network');
    };
    const out=await fetchSingleVideo('https://www.instagram.com/reel/abcdefg/',{useTeamCredentials:true});
    assert.equal(out.caption,'legacy result');assert.ok(seen.includes('Bearer legacy-ts'));assert.ok(seen.includes('Bearer legacy-ap'));
  `,{VERCEL:'1',VIDEO_CREDENTIALS_MODE:'env-only'});
});

test('invalid credential mode fails closed for both managed and environment-only extraction', () => {
  runIsolated(`
    import assert from 'node:assert/strict';
    import {videoKeyStorageStatus,videoProviderInfo,videoProviderEnvironmentKey,updateVideoProvider} from './bridge-store.js';
    process.env.APIFY_TOKEN='paid-env';
    assert.equal(videoKeyStorageStatus().mode,'invalid');assert.equal(videoKeyStorageStatus().durable,false);
    await assert.rejects(videoProviderInfo('apify'));assert.throws(()=>videoProviderEnvironmentKey('apify'));await assert.rejects(updateVideoProvider('apify','save','key'));
  `,{VIDEO_CREDENTIALS_MODE:'typo'});
});

test('environment-only mode switches accounts only when explicitly selected', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import {updateVideoProvider,videoProviderInfo} from './bridge-store.js';
    process.env.APIFY_TOKEN='environment-account'; await updateVideoProvider('apify','save','managed-account');
    assert.equal((await videoProviderInfo('apify')).key,'managed-account');
    process.env.VIDEO_CREDENTIALS_MODE='env-only'; assert.equal((await videoProviderInfo('apify')).key,'environment-account');
    await assert.rejects(updateVideoProvider('apify','clear'));
    process.env.VIDEO_CREDENTIALS_MODE='managed'; assert.equal((await videoProviderInfo('apify')).key,'managed-account');
  `);
});

test('failed team authentication never falls back to paid environment credentials', () => {
  runIsolated(`
    import assert from 'node:assert/strict'; import {videoCredentialOptions} from './server.js'; import {fetchSingleVideo} from './video-extractor.js';
    process.env.TOKSCRIPT_API_KEY='paid-ts';process.env.APIFY_TOKEN='paid-ap';
    const req={method:'POST',body:{workspace:'aisimple'},query:{},headers:{origin:'https://outlier.aisimple.co',host:'outlier.aisimple.co'},socket:{remoteAddress:'1.2.3.4'},originalUrl:'/api/videos/analyze'};
    let options=await videoCredentialOptions(req);assert.deepEqual(options,{useTeamCredentials:false,disableProviderCredentials:true});
    let calls=0;globalThis.fetch=async()=>{calls++;throw Error('unexpected network');};
    const result=await fetchSingleVideo('https://www.instagram.com/reel/abcdefg/',options);assert.equal(calls,0);assert.equal(result.fetchDiagnostics,'');
    options=await videoCredentialOptions({...req,body:{workspace:'other'}});assert.deepEqual(options,{useTeamCredentials:false,disableProviderCredentials:false});
    options=await videoCredentialOptions({...req,body:{}});assert.deepEqual(options,{useTeamCredentials:false,disableProviderCredentials:false});
    options=await videoCredentialOptions({...req,body:{workspace:'other',workspaceId:'aisimple'}});assert.deepEqual(options,{useTeamCredentials:false,disableProviderCredentials:true});
  `,{VERCEL:'1'});
});

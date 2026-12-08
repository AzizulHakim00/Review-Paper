import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAccessHandler} from '../cloudflare-access.mjs';
const env={ACCESS_AUD:'test-aud',WORKSPACE_OWNER_EMAIL:'owner@example.test',BUCKET:{},DB:{prepare:()=>({first:async()=>null})}};
const req=()=>new Request('https://example.test/api/state',{headers:{'oai-authenticated-user-id':'forged'}});
const handler=createAccessHandler(async (request,env)=>Response.json({id:request.headers.get('oai-authenticated-user-id'),local:env.LOCAL_USER_EMAIL||null}));
const ctx=(email,aud='test-aud')=>({access:{aud,getIdentity:async()=>({email})}});
test('reject forged headers without platform Access',async()=>assert.equal((await handler(req(),env,{})).status,401));
test('reject wrong Access audience',async()=>assert.equal((await handler(req(),env,ctx('owner@example.test','wrong'))).status,401));
test('deny non-owner first initialization',async()=>assert.equal((await handler(req(),env,ctx('reader@example.test'))).status,503));
test('accept configured owner and replace forged headers',async()=>{
  const r=await handler(req(),{...env,LOCAL_USER_EMAIL:'spoof'},ctx('OWNER@example.test'));
  assert.deepEqual(await r.json(),{id:'access:owner@example.test',local:null});
});
test('permit authenticated teammates after owner exists',async()=>{
  const r=await handler(req(),{...env,DB:{prepare:()=>({first:async()=>({id:'access:owner@example.test'})})}},ctx('reader@example.test'));
  assert.equal((await r.json()).id,'access:reader@example.test');
});
test('fail closed without storage or expected audience',async()=>assert.equal((await handler(req(),{...env,ACCESS_AUD:''},ctx('owner@example.test'))).status,503));

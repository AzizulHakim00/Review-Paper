import assert from 'node:assert/strict';
import test from 'node:test';
import {createGithubHandler} from '../cloudflare-github.mjs';

const origin = 'https://fedtrace.example';
const env = {
  WORKSPACE_ORIGIN:origin, WORKSPACE_OWNER_GITHUB_ID:'123',
  GITHUB_CLIENT_ID:'test-client', GITHUB_CLIENT_SECRET:'test-secret',
  WORKSPACE_SESSION_KEY:Buffer.alloc(32, 7).toString('base64url'),
  BUCKET:{}, DB:{prepare:()=>({first:async()=>null})},
};

function stubbed(user = {id:123, login:'test-owner'}) {
  return createGithubHandler(
    async request => new Response(request.headers.get('oai-authenticated-user-id')),
    async (url, options) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        assert.equal(options.body.get('code'), 'test-code');
        assert.equal(options.body.get('redirect_uri'), origin + '/auth/github/callback');
        assert.match(options.body.get('code_verifier'), /^[A-Za-z0-9_-]{43}$/);
        return Response.json({access_token:'test-token', token_type:'bearer', scope:''});
      }
      assert.equal(url, 'https://api.github.com/user');
      return Response.json(user);
    },
  );
}

async function signIn(handler) {
  const start = await handler(new Request(origin + '/auth/github'), env);
  assert.equal(start.status, 303);
  const destination = new URL(start.headers.get('Location'));
  assert.equal(destination.origin,'https://github.com');
  assert.equal(destination.searchParams.get('code_challenge_method'),'S256');
  const transient = start.headers.getSetCookie()[0];
  assert.match(transient,/; Secure; HttpOnly; SameSite=Lax/);
  const cookie = transient.split(';')[0];
  const callback = origin + '/auth/github/callback?code=test-code&state=';
  assert.equal((await handler(new Request(callback + 'wrong', {headers:{Cookie:cookie}}), env)).status, 401);
  const completed = await handler(new Request(callback + destination.searchParams.get('state'), {headers:{Cookie:cookie}}), env);
  assert.equal(completed.status, 303);
  assert.equal(completed.headers.get('Location'),'/');
  return completed.headers.getSetCookie().find(value => value.startsWith('__Host-fedtrace-session=')).split(';')[0];
}

test('GitHub sessions are required and caller identity headers are ignored', async () => {
  const handler = stubbed();
  const url = origin + '/api/pdfs';
  assert.equal((await handler(new Request(url,{headers:{'OAI-Authenticated-User-Id':'forged'}}), env)).status, 401);
  const cookie = await signIn(handler);
  const protectedResponse = await handler(new Request(url,{headers:{Cookie:cookie, 'OAI-Authenticated-User-Id':'forged'}}), env);
  assert.equal(await protectedResponse.text(), 'github:123');
  const [payload, signature] = cookie.split('.');
  const changed = payload + '.' + (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
  assert.equal((await handler(new Request(url,{headers:{Cookie:changed}}), env)).status, 401);
  assert.equal((await handler(new Request(url.replace(origin,'https://wrong.example'),{headers:{Cookie:cookie}}), env)).status, 503);
});

test('only the configured GitHub owner can bootstrap the workspace', async () => {
  const handler = stubbed({id:456,login:'guest'});
  const cookie = await signIn(handler);
  assert.equal((await handler(new Request(origin + '/api/state',{headers:{Cookie:cookie}}), env)).status, 403);
  const initialized = {...env,DB:{prepare:()=>({first:async()=>({id:'github:123'})})}};
  assert.equal(await (await handler(new Request(origin + '/api/state',{headers:{Cookie:cookie}}), initialized)).text(), 'github:456');
});

test('sign-out requires the workspace origin and expires session cookies', async () => {
  const handler = stubbed();
  const request = origin + '/auth/logout';
  assert.equal((await handler(new Request(request, {method:'POST',headers:{Origin:'https://other.example'}}), env)).status,403);
  const logout = await handler(new Request(request, {method:'POST',headers:{Origin:origin}}), env);
  assert.equal(logout.status,303);
  assert.ok(logout.headers.getSetCookie().every(cookie=>cookie.includes('Max-Age=0')));
});

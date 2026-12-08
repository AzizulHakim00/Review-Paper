import {forwardVerifiedIdentity} from './cloudflare-access.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const sessionCookie = '__Host-fedtrace-session';
const oauthCookie = '__Host-fedtrace-oauth';
const sessionSeconds = 8 * 60 * 60;
const oauthSeconds = 10 * 60;

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), letter => letter.charCodeAt(0));
}

function nonce() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}

async function sessionKey(value) {
  return crypto.subtle.importKey('raw', decode(value), {name:'HMAC', hash:'SHA-256'}, false, ['sign','verify']);
}

async function seal(key, purpose, data, seconds) {
  const payload = encode(encoder.encode(JSON.stringify({
    purpose, data, expires: Math.floor(Date.now() / 1000) + seconds,
  })));
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return payload + '.' + encode(new Uint8Array(signature));
}

async function unseal(key, purpose, token) {
  if (!/^[A-Za-z0-9_-]{1,1200}\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, signature] = token.split('.');
  try {
    if (!await crypto.subtle.verify('HMAC', key, decode(signature), encoder.encode(payload))) return null;
    const value = JSON.parse(decoder.decode(decode(payload)));
    return value.purpose === purpose && value.expires > Date.now() / 1000 ? value.data : null;
  } catch {
    return null;
  }
}

function cookieValue(request, name) {
  return (request.headers.get('Cookie') || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1) || '';
}

function setCookie(name, value, seconds) {
  return name + '=' + value + '; Path=/; Max-Age=' + seconds + '; Secure; HttpOnly; SameSite=Lax';
}

function headers() {
  return new Headers({
    'Cache-Control':'no-store', 'Referrer-Policy':'no-referrer',
    'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  });
}

function redirect(location, cookies = []) {
  const responseHeaders = headers();
  responseHeaders.set('Location', location);
  for (const cookie of cookies) responseHeaders.append('Set-Cookie', cookie);
  return new Response(null, {status:303, headers:responseHeaders});
}

function page(request, status, message, showLink = false) {
  const responseHeaders = headers();
  responseHeaders.set('Content-Type', 'text/html; charset=utf-8');
  const link = showLink ? '<p><a href="/auth/github">Sign in with GitHub</a></p>' : '';
  const body = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FedTRACE-Dx Research Desk</title><main><h1>FedTRACE-Dx Research Desk</h1><p>' + message + '</p>' + link + '</main>';
  return new Response(request.method === 'HEAD' ? null : body, {status, headers:responseHeaders});
}

export function createGithubHandler(handler, fetcher = fetch) {
  return async (request, env) => {
    const url = new URL(request.url);
    if (url.pathname === '/health' && ['GET','HEAD'].includes(request.method)) {
      return handler(request,{...env,LOCAL_DEPLOYMENT:undefined,INDEPENDENT_ACCESS:true});
    }
    if (!env.DB || !env.BUCKET || !env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET ||
        !/^[1-9]\d*$/.test(env.WORKSPACE_OWNER_GITHUB_ID || '') ||
        !/^[A-Za-z0-9_-]{43}$/.test(env.WORKSPACE_SESSION_KEY || '') ||
        url.protocol !== 'https:' || url.origin !== env.WORKSPACE_ORIGIN) {
      return page(request, 503, 'This private workspace is awaiting configuration.');
    }
    const key = await sessionKey(env.WORKSPACE_SESSION_KEY);
    const callback = env.WORKSPACE_ORIGIN + '/auth/github/callback';

    if (request.method === 'GET' && url.pathname === '/auth/github') {
      const state = nonce();
      const verifier = nonce();
      const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
      const destination = new URL('https://github.com/login/oauth/authorize');
      destination.search = new URLSearchParams({
        client_id:env.GITHUB_CLIENT_ID, redirect_uri:callback, state, scope:'',
        code_challenge:challenge, code_challenge_method:'S256', allow_signup:'false',
      });
      const token = await seal(key, 'oauth', {state, verifier}, oauthSeconds);
      return redirect(destination.href, [setCookie(oauthCookie, token, oauthSeconds)]);
    }
    if (request.method === 'GET' && url.pathname === '/auth/github/callback') {
      const attempt = await unseal(key, 'oauth', cookieValue(request, oauthCookie));
      const code = url.searchParams.get('code');
      if (!attempt || attempt.state !== url.searchParams.get('state') || !code || code.length > 512) {
        return page(request, 401, 'The sign-in attempt expired or was cancelled.', true);
      }
      try {
        const result = await fetcher('https://github.com/login/oauth/access_token', {
          method:'POST', redirect:'error', headers:{Accept:'application/json'},
          body:new URLSearchParams({
            client_id:env.GITHUB_CLIENT_ID, client_secret:env.GITHUB_CLIENT_SECRET,
            code, redirect_uri:callback, code_verifier:attempt.verifier,
          }),
        });
        if (!result.ok) return page(request, 502, 'GitHub sign-in is temporarily unavailable.', true);
        const grant = await result.json();
        if (typeof grant.access_token !== 'string' || grant.token_type?.toLowerCase() !== 'bearer' || grant.scope) {
          return page(request, 401, 'Sign-in requires public GitHub profile access only.', true);
        }
        const profile = await fetcher('https://api.github.com/user', {
          redirect:'error',
          headers:{
            Accept:'application/vnd.github+json', Authorization:'Bearer ' + grant.access_token,
            'User-Agent':'FedTRACE-Dx', 'X-GitHub-Api-Version':'2022-11-28',
          },
        });
        if (!profile.ok) return page(request, 502, 'GitHub sign-in is temporarily unavailable.', true);
        const {id, login} = await profile.json();
        if (!Number.isSafeInteger(id) || id < 1 || !/^[A-Za-z0-9-]{1,39}$/.test(login || '')) {
          return page(request, 401, 'GitHub did not provide a valid account identity.', true);
        }
        const session = await seal(key, 'session', {id:String(id), login}, sessionSeconds);
        return redirect('/', [setCookie(oauthCookie,'',0), setCookie(sessionCookie,session,sessionSeconds)]);
      } catch {
        return page(request, 502, 'GitHub sign-in is temporarily unavailable.', true);
      }
    }
    if (request.method === 'POST' && url.pathname === '/auth/logout') {
      if (request.headers.get('Origin') !== env.WORKSPACE_ORIGIN) return page(request, 403, 'Open the workspace to sign out.');
      return redirect('/', [setCookie(sessionCookie,'',0), setCookie(oauthCookie,'',0)]);
    }

    const session = await unseal(key, 'session', cookieValue(request, sessionCookie));
    if (!session) return page(request, url.pathname === '/' && ['GET','HEAD'].includes(request.method) ? 200 : 401, 'Sign in to access the private research workspace.', true);
    if (session.id !== env.WORKSPACE_OWNER_GITHUB_ID) {
      const owner = await env.DB.prepare("SELECT id FROM workspace_members WHERE role = 'owner' LIMIT 1").first();
      if (!owner) return page(request, 403, 'The workspace owner must sign in first.');
    }
    return forwardVerifiedIdentity(handler, request, env, {id:'github:' + session.id, name:session.login});
  };
}

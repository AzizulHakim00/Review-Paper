// Separate independent deployment adapter; existing ChatGPT Sites and local hosting are unchanged.
const reply=(error,status)=>new Response(JSON.stringify({error}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
export function createAccessHandler(handler) {
  return async (request,env,ctx)=>{
    const url=new URL(request.url);
    if(url.pathname==='/health'&&['GET','HEAD'].includes(request.method))return handler(request,{...env,LOCAL_DEPLOYMENT:undefined,INDEPENDENT_ACCESS:true});
    // ctx.access is provided only by Cloudflare after Access authenticated this Worker invocation.
    // Never accept identity headers supplied by an external client.
    if(!env.ACCESS_AUD||!env.WORKSPACE_OWNER_EMAIL||!env.DB||!env.BUCKET)return reply('Workspace deployment is not configured.',503);
    if(!ctx?.access||ctx.access.aud!==env.ACCESS_AUD)return reply('Sign in through the workspace access policy.',401);
    let identity;
    try{identity=await ctx.access.getIdentity();}catch{return reply('Unable to verify workspace identity.',401);}
    const email=String(identity?.email||'').trim().toLowerCase();
    if(!email||email.length>254||!/^[^\s@]+@[^\s@]+$/.test(email))return reply('A verified email identity is required.',401);
    const owner=String(env.WORKSPACE_OWNER_EMAIL).trim().toLowerCase();
    if(email!==owner){
      const exists=await env.DB.prepare("SELECT id FROM workspace_members WHERE role = 'owner' LIMIT 1").first();
      if(!exists)return reply('The workspace owner must initialize this workspace first.',503);
    }
    return forwardVerifiedIdentity(handler, request, env, {id:'access:'+email,email,name:identity.name||email.split('@')[0]});
  };
}

export function forwardVerifiedIdentity(handler, request, env, {id, email = '', name}) {
  const headers = new Headers(request.headers);
  for (const key of [...headers.keys()]) if (key.startsWith('oai-authenticated-user-')) headers.delete(key);
  headers.set('oai-authenticated-user-id', id);
  if (email) headers.set('oai-authenticated-user-email', email);
  headers.set('oai-authenticated-user-full-name-encoding','percent-encoded-utf-8');
  headers.set('oai-authenticated-user-full-name', encodeURIComponent(String(name).slice(0,120)));
  return handler(new Request(request,{headers}),{...env,LOCAL_USER_EMAIL:undefined,LOCAL_DEPLOYMENT:undefined,INDEPENDENT_ACCESS:true});
}

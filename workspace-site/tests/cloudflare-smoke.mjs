// Local workerd/D1/Durable Object and Access simulation: no account, billing, or real research PDFs.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFile,mkdtemp,writeFile,rm,readdir,cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

const base='http://127.0.0.1:4188';
const temp=await mkdtemp(join(tmpdir(),'fedtrace-workerd-'));
const config=resolve('wrangler.test-generated.toml');
const cli=resolve('node_modules/wrangler/bin/wrangler.js');
let localStore=join(temp,'state');
const env={...process.env,CI:'true',WRANGLER_SEND_METRICS:'false'};
delete env.CLOUDFLARE_API_TOKEN;delete env.CLOUDFLARE_API_KEY;delete env.CLOUDFLARE_ACCOUNT_ID;
const args=(...rest)=>[cli,...rest,'--config',config];
function run(...rest){
  const result=spawnSync(process.execPath,args(...rest),{env,stdio:'inherit'});
  assert.equal(result.status,0,'Wrangler command failed: '+rest.join(' '));
}
let processHandle;
async function stop(){
  if(!processHandle)return;
  const child=processHandle;processHandle=null;
  if(child.exitCode!==null)return;
  const exited=new Promise(resolve=>child.once('exit',resolve));
  child.kill();await Promise.race([exited,delay(5000)]);
  if(child.exitCode===null)child.kill('SIGKILL');
}
async function configFor(identity){
  const text=(await readFile('wrangler.toml.example','utf8'))
    .replace('REPLACE_WITH_YOUR_D1_DATABASE_ID','00000000-0000-4000-8000-000000000001')
    + '\n[vars]\nACCESS_AUD = "local-test-audience"\nWORKSPACE_OWNER_EMAIL = "owner@example.test"\nAPP_ENCRYPTION_KEY = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="\n'
    +(identity?'\n[access.dev]\naud = "local-test-audience"\n[access.dev.identity]\nemail = "'+identity+'"\n':'');
  await writeFile(config,text);
}
async function start(identity){
  await configFor(identity);
  processHandle=spawn(process.execPath,args('dev','--local','--ip','127.0.0.1','--port','4188','--persist-to',localStore),{env,stdio:'inherit'});
  for(let n=0;n<120;n++){
    if(processHandle.exitCode!==null)throw Error('Wrangler exited');
    try{if((await fetch(base+'/health')).ok)return;}catch{}
    await delay(250);
  }
  throw Error('Local Worker startup timeout');
}
const pdf=Buffer.concat([
  Buffer.from('%PDF-1.4\n'),
  Buffer.alloc(512 * 1024 - 8, 0x41),
  Buffer.alloc(512 * 1024, 0x42),
  Buffer.from('%%EOF\n'),
]);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+VEAAAAASUVORK5CYII=', 'base64');
const api=(path,options)=>fetch(base+path,options);
const json=async(path,options)=>{const r=await api(path,options);assert.ok(r.ok,path+' '+r.status+' '+await r.clone().text());return r.json();};
try{
  await configFor('owner@example.test');
  run('deploy','--dry-run','--outdir',join(temp,'bundle'),'--minify');
  const bundles=await readdir(join(temp,'bundle'));
  const code=bundles.filter(name=>name.endsWith('.js')||name.endsWith('.mjs'));
  assert.ok(code.length,'No Worker bundle');
  let gzip=0;
  for(const file of code)gzip+=gzipSync(await readFile(join(temp,'bundle',file))).length;
  console.log('Worker compressed JavaScript bytes:',gzip);
  assert.ok(gzip<=3*1024*1024,'Worker exceeds 3 MiB free-plan compressed limit');
  run('d1','migrations','apply','fedtrace-dx','--local','--persist-to',localStore);
  await start('owner@example.test');
  const state=await json('/api/state');
  assert.equal(state.user.role,'owner');
  const corpusPath=process.env.FEDTRACE_VERIFIED_PAPERS;
  if(corpusPath){
    const manifest=JSON.parse(await readFile('data/pdf-manifest.json','utf8'));
    for(const id of Object.keys(manifest)){
      const bytes=await readFile(join(corpusPath,id+'.pdf'));
      const response=await api('/api/pdfs/'+id,{method:'PUT',body:bytes});
      assert.equal(response.status,201,id+' '+await response.text());
    }
    assert.deepEqual((await json('/api/pdfs')).ids,Object.keys(manifest).sort());
    for(const [id,expected] of Object.entries(manifest)){
      const response=await api('/api/pdfs/'+id);
      assert.equal(response.status,200,id);
      const bytes=Buffer.from(await response.arrayBuffer());
      assert.equal(bytes.length,expected.bytes,id);
      assert.equal(createHash('sha256').update(bytes).digest('hex'),expected.sha256,id);
    }
    console.log('PASS local import and checksum read-back for '+Object.keys(manifest).length+' audited PDFs');
  }
  const catalog=await json('/api/catalog');assert.equal(catalog.papers.length,647);
  const manifest=JSON.parse(await readFile('data/pdf-manifest.json','utf8'));
  const candidate=catalog.papers.find(p=>!Object.hasOwn(manifest,p.id));
  assert.ok(candidate);
  const path='/api/pdfs/'+candidate.id;
  const uploaded=await api(path,{method:'PUT',headers:{'Content-Type':'application/pdf'},body:pdf});
  assert.equal(uploaded.status,201,await uploaded.text());
  assert.ok((await json('/api/pdfs')).ids.includes(candidate.id));
  const split=512 * 1024;
  const partial=await api(path,{headers:{Range:'bytes='+ (split-4) + '-' + (split+4)}});
  assert.equal(partial.status,206);
  assert.equal(partial.headers.get('content-range'),'bytes '+(split-4)+'-'+(split+4)+'/'+pdf.length);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()),pdf.subarray(split-4,split+5));
  const suffix=await api(path,{headers:{Range:'bytes=-6'}});
  assert.equal(suffix.status,206);
  assert.equal(await suffix.text(),'%%EOF\n');
  assert.equal((await api(path,{headers:{Range:'bytes='+pdf.length+'-'}})).status,416);
  const head=await api(path,{method:'HEAD'});
  assert.equal(head.headers.get('content-length'),String(pdf.length));
  const form=new FormData();
  form.set('image',new Blob([png],{type:'image/png'}),'synthetic.png');
  const image=await json('/api/images',{method:'POST',body:form});
  const invitation=await json('/api/invites',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"role":"reader"}'});
  const evidence={id:'test-evidence',paperId:candidate.id,body:{findings:'Synthetic finding',sourcePage:'1',verification:'verified'}};
  await json('/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(evidence)});
  const doc=state.docs[0];assert.ok(doc);
  const body={id:doc.id,title:doc.title,html:'<p>Synthetic persistent D1 check.</p>',version:doc.version};
  await json('/api/docs',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  await stop();
  const restored=join(temp,'restored');
  await cp(localStore,restored,{recursive:true});
  localStore=restored;
  await start('owner@example.test');
  assert.ok((await json('/api/pdfs')).ids.includes(candidate.id),'Media storage did not restore');
  assert.deepEqual(Buffer.from(await (await api(path)).arrayBuffer()),pdf);
  assert.deepEqual(Buffer.from(await (await api(image.url)).arrayBuffer()),png);
  assert.equal((await json('/api/evidence')).entries[0].body.verification,'verified');
  const duplicate=await api(path,{method:'PUT',headers:{'Content-Type':'application/pdf'},body:pdf});
  assert.equal(duplicate.status,409);
  assert.equal((await api(path,{method:'PUT',headers:{origin:'https://external.example.test'},body:pdf})).status,403);
  assert.ok((await json('/api/state')).docs.some(d=>d.html.includes('Synthetic persistent D1 check.')),'D1 state did not persist');
  await stop();
  await start(null);
  assert.equal((await api('/api/state',{headers:{'oai-authenticated-user-id':'forged'}})).status,401);
  assert.equal((await api(path,{headers:{'oai-authenticated-user-id':'forged'}})).status,401);
  await stop();
  await start('reader@example.test');
  const guest=await json('/api/state');assert.equal(guest.user.role,'guest');
  assert.equal((await api(path)).status,403);
  await json('/api/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:invitation.code})});
  assert.equal((await json('/api/state')).user.role,'reader');
  assert.equal((await api(path)).status,200);
  assert.equal((await api(path,{method:'PUT',body:pdf})).status,403);
  assert.equal((await json('/api/evidence')).entries.length,1);
  assert.equal((await api('/api/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(evidence)})).status,403);
  console.log('PASS simulated Access, D1 and Durable Object snapshot restore, PDF ranges, figure image storage, invitation and reader permissions.');
}finally{await stop();await rm(config,{force:true});await rm(temp,{recursive:true,force:true});}

import {createServer} from 'node:http';
import {mkdirSync,readFileSync,writeFileSync,existsSync,statSync,createReadStream,readdirSync,renameSync,rmSync} from 'node:fs';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import worker from './dist/server/index.js';

const directory=new URL('.workspace-local/',import.meta.url);
const directoryPath=fileURLToPath(directory);
const figures=join(directoryPath,'figures');
const papers=join(directoryPath,'papers');
for (const path of [figures,papers]) mkdirSync(path,{recursive:true});
const database=new DatabaseSync(join(directoryPath,'desk.sqlite'));
if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_members'").get()){
  database.exec(readFileSync(new URL('drizzle/0000_workspace.sql',import.meta.url),'utf8'));
}
if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspace_workshop'").get()){
  database.exec(readFileSync(new URL('drizzle/0001_workshop.sql',import.meta.url),'utf8'));
}
function prepare(sql, params=[]) {
  return {
    bind:(...next)=>prepare(sql,next),
    first:async()=>database.prepare(sql).get(...params) ?? null,
    all:async()=>({results:database.prepare(sql).all(...params)}),
    run:async()=>{
      const st=database.prepare(sql);
      if(/\bRETURNING\b/i.test(sql))return {results:st.all(...params)};
      const result=st.run(...params);
      return {results:[],meta:{changes:result.changes}};
    }
  };
}
const DB={prepare, async batch(statements){
  database.exec('BEGIN');
  try{
    const output=[];
    for(const statement of statements) {
      // Local requests are serialized below. SQLite keeps all writes in one transaction.
      try{output.push(await statement.all());}
      catch(error){if(error.code!=='ERR_SQLITE_ERROR'||!/does not return data/i.test(error.message))throw error;output.push(await statement.run());}
    }
    database.exec('COMMIT');return output;
  }catch(error){database.exec('ROLLBACK');throw error;}
}};
function filePath(key){
  if(/^figures\/[0-9a-f-]+$/i.test(key))return join(figures,key.slice(8));
  if(/^papers\/(FTD-\d{3}|REF-\d{2}|PROJECT-\d{2})\.pdf$/.test(key))return join(papers,key.slice(7));
  throw new Error("Invalid object key.");
}
function headObject(key){
  const file=filePath(key);
  const metadata=file+".json";
  if(existsSync(file)&&existsSync(metadata))return {size:statSync(file).size,...JSON.parse(readFileSync(metadata,"utf8"))};
  // Accept legacy figures written before the paper storage adapter existed.
  const type=file+".type";
  if(key.startsWith("figures/")&&existsSync(file)&&existsSync(type))return {size:statSync(file).size,httpMetadata:{contentType:readFileSync(type,"utf8")}};
  return null;
}
const BUCKET={
  async put(key,bytes,options){
    if(options.onlyIf?.etagDoesNotMatch==="*"&&headObject(key))return null;
    const file=filePath(key);
    const suffix="."+randomBytes(6).toString("hex")+".tmp";
    try {
      writeFileSync(file+suffix,Buffer.from(bytes));
      writeFileSync(file+".json"+suffix,JSON.stringify({httpMetadata:options.httpMetadata,customMetadata:options.customMetadata}));
      renameSync(file+suffix,file);
      renameSync(file+".json"+suffix,file+".json");
    } finally {
      rmSync(file+suffix,{force:true});
      rmSync(file+".json"+suffix,{force:true});
    }
    return headObject(key);
  },
  async head(key){return headObject(key);},
  async get(key,options){
    const meta=headObject(key);
    if(!meta)return null;
    const range=options?.range;
    const stream=range?{start:range.offset,end:range.offset+range.length-1}:undefined;
    return {...meta,body:Readable.toWeb(createReadStream(filePath(key),stream))};
  },
  async list({prefix}){
    const objects=readdirSync(papers).filter(name=>name.endsWith(".pdf")).map(name=>({key:"papers/"+name})).filter(entry=>entry.key.startsWith(prefix)&&headObject(entry.key));
    return {objects,truncated:false};
  }
};
const keyPath=join(directoryPath,'key');
if(!existsSync(keyPath))writeFileSync(keyPath,randomBytes(32).toString('base64'),{mode:0o600});
const env={DB,BUCKET,LOCAL_USER_EMAIL:'local@fedtrace.invalid',LOCAL_USER_NAME:'Local researcher',
  APP_ENCRYPTION_KEY:readFileSync(keyPath,'utf8'),GROQ_API_KEY:process.env.GROQ_API_KEY,GROQ_MODEL:process.env.GROQ_MODEL};
let queue=Promise.resolve();
const host=process.env.HOST || '127.0.0.1';
const port=Number(process.env.PORT || '4173');
const server=createServer((req,res)=>{
  const method=req.method;
  const headers=new Headers(req.headers);
  const origin='http://'+(req.headers.host||host+':'+port);
  const init={method,headers};
  if(!['GET','HEAD'].includes(method)){init.body=Readable.toWeb(req);init.duplex='half';}
  const request=new Request(new URL(req.url,origin),init);
  const run=queue.then(()=>worker.fetch(request,env));
  queue=run.catch(()=>{});
  run.then(async(r)=>{
    res.writeHead(r.status,Object.fromEntries(r.headers.entries()));
    if(r.body)Readable.fromWeb(r.body).pipe(res);else res.end();
  }).catch(()=>{res.writeHead(500);res.end('Local workspace failed.');});
});
server.listen(port,host,()=>console.log('FedTRACE-Dx research desk on http://'+host+':'+port));

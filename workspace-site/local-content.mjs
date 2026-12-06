import {execFile as runFile, spawn} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {readdir, realpath, stat} from 'node:fs/promises';
import {basename, join, relative, sep} from 'node:path';
import {Readable} from 'node:stream';
import {promisify} from 'node:util';

const execFile=promisify(runFile);
const tools={info:'pdfinfo',image:'pdftoppm',text:'pdftotext',ocr:'tesseract'};
const paperId=/^(FTD-\d{3}|REF-\d{2}|PROJECT-\d{2})$/;
const noStore={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{...noStore,'Content-Type':'application/json; charset=utf-8'}});

export function localContent({paperDirectory,datasetDirectory}) {
  const cached=new Map();
  const jobs=new Map();
  let storedBytes=0;
  const limit=26 * 1024 * 1024;
  function memo(key,action) {
    if(cached.has(key)){
      const item=cached.get(key);
      cached.delete(key);cached.set(key,item);
      return item.result;
    }
    if(jobs.has(key))return jobs.get(key);
    if(jobs.size>=6)return Promise.reject(Object.assign(new Error('The reader is busy. Try this page again.'),{status:503}));
    const task=(async()=>{
      const result=await action();
      const size=Buffer.isBuffer(result)?result.length:Buffer.byteLength(JSON.stringify(result));
      if(size<limit){
        while(storedBytes+size>limit){
          const oldest=cached.keys().next().value;
          storedBytes-=cached.get(oldest).size;
          cached.delete(oldest);
        }
        cached.set(key,{size,result});storedBytes+=size;
      }
      return result;
    })().finally(()=>jobs.delete(key));
    jobs.set(key,task);
    return task;
  }
  async function run(tool,args,maxBuffer=6*1024*1024){
    return (await execFile(tools[tool],args,{encoding:'buffer',maxBuffer,timeout:25000,windowsHide:true})).stdout;
  }
  async function renderPdf(id,part,page) {
    if(!paperId.test(id))return json({error:'Paper not found.'},404);
    const file=join(paperDirectory,id+'.pdf');
    const info=await stat(file).catch(()=>null);
    const sidecar=await stat(file+'.json').catch(()=>null);
    if(!info?.isFile()||!sidecar?.isFile())return json({error:'Import the PDF for this paper first.'},404);
    const tag=id+':'+info.size+':'+info.mtimeMs+':'+info.ino;
    const meta=await memo(tag,async()=>{
      const info=await run('info',[file]);
      const count=Number(/^Pages:\s*(\d+)/m.exec(info.toString('utf8'))?.[1]);
      if(!Number.isSafeInteger(count)||count<1)throw Error('Invalid paper page count.');
      return {pages:count};
    });
    if(part==='info')return json(meta);
    if(!Number.isSafeInteger(page)||page<1||page>meta.pages)return json({error:'Page is outside this paper.'},404);
    const pageFlags=['-f',String(page),'-l',String(page)];
    function getImage() {
      return memo(tag+':image:'+page,()=>run('image',[...pageFlags,'-scale-to','1700','-singlefile','-png',file]));
    }
    if(part==='image') {
      const image=await getImage();
      return new Response(image,{headers:{...noStore,'Content-Type':'image/png','Content-Length':String(image.length)}});
    }
    if(part==='text') {
      return json(await memo(tag+':text:'+page,async()=>{
        const extracted=(await run('text',[...pageFlags,'-layout','-enc','UTF-8',file,'-'],1024*1024)).toString('utf8').trim();
        if(extracted)return {text:extracted,method:'embedded'};
        try {
          const image=await getImage();
          const recognized=await new Promise((resolve,reject)=>{
            // OCR receives the rendered page image.
            const process=spawn(tools.ocr,['stdin','stdout','-l','eng'],{stdio:['pipe','pipe','ignore'],windowsHide:true});
            const timer=setTimeout(()=>process.kill(),20000);
            let result='';
            process.stdout.setEncoding('utf8');
            process.stdout.on('data',chunk=>{result+=chunk;if(result.length>1024*1024)process.kill();});
            process.stdin.on('error',()=>{});
            process.on('error',error=>{clearTimeout(timer);reject(error);});
            process.on('close',code=>{clearTimeout(timer);code===0?resolve(result):reject(Error('OCR failed.'));});
            process.stdin.end(image);
          });
          return recognized.trim()?{text:recognized.trim(),method:'ocr'}:{text:'',method:'none'};
        } catch {return {text:'',method:'none'};}
      }));
    }
    return json({error:'Reader view not found.'},404);
  }

  async function datasets() {
    const files=[];
    const folders=[{path:datasetDirectory,prefix:'',depth:0}];
    while(folders.length&&files.length<1000){
      const folder=folders.pop();
      const items=await readdir(folder.path,{withFileTypes:true}).catch(error=>error.code==='ENOENT'?[]:Promise.reject(error));
      for(const entry of items){
        if(entry.name.startsWith('.')||files.length>=1000)continue;
        const name=folder.prefix+entry.name;
        const path=join(folder.path,entry.name);
        if(entry.isDirectory()&&folder.depth<6){folders.push({path,prefix:name+'/',depth:folder.depth+1});continue;}
        if(!entry.isFile())continue;
        const info=await stat(path).catch(()=>null);
        if(info?.isFile())files.push({name,bytes:info.size,modifiedAt:info.mtime.toISOString(),id:Buffer.from(name).toString('base64url')});
      }
    }
    return files.sort((a,b)=>a.name.localeCompare(b.name));
  }

  async function downloadDataset(id,request) {
    if(!/^[A-Za-z0-9_-]{1,1500}$/.test(id))return json({error:'Dataset file not found.'},404);
    const name=Buffer.from(id,'base64url').toString('utf8');
    const segments=name.split('/');
    if(segments.length>7||segments.some(part=>!part||part.startsWith('.')||/[\\:\u0000-\u001f]/u.test(part)))return json({error:'Dataset file not found.'},404);
    const root=await realpath(datasetDirectory).catch(()=>null);
    if(!root)return json({error:'Dataset file not found.'},404);
    let candidate=root;
    for(const part of segments){
      const next=join(candidate,part);
      const physical=await realpath(next).catch(()=>null);
      const offset=physical&&relative(root,physical);
      if(!offset||offset==='..'||offset.startsWith('..'+sep)||physical!==next)return json({error:'Dataset file not found.'},404);
      candidate=physical;
    }
    const info=await stat(candidate).catch(()=>null);
    if(!info?.isFile())return json({error:'Dataset file not found.'},404);
    const encoded=encodeURIComponent(basename(candidate)).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
    const headers={...noStore,'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encoded,'Accept-Ranges':'bytes'};
    const ranges=request.headers.get('range');
    let start=0,end=info.size-1,status=200;
    if(ranges){
      const interval=/^bytes=(\d*)-(\d*)$/.exec(ranges);
      if(interval?.[1]){
        start=Number(interval[1]);end=interval[2]?Math.min(end,Number(interval[2])):end;
      }else if(interval?.[2]){
        start=Math.max(0,info.size-Number(interval[2]));
      }else start=-1;
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end){
        return new Response(null,{status:416,headers:{...headers,'Content-Range':'bytes */'+info.size}});
      }
      headers['Content-Range']='bytes '+start+'-'+end+'/'+info.size;status=206;
    }
    headers['Content-Length']=String(end-start+1);
    const body=request.method==='HEAD'||info.size===0?null:Readable.toWeb(createReadStream(candidate,{start,end}));
    return new Response(body,{status,headers});
  }

  return async function serve(request) {
    const {pathname}=new URL(request.url);
    try {
      if(pathname==='/api/local/datasets'&&request.method==='GET')return json({files:await datasets()});
      const file=/^\/api\/local\/datasets\/([A-Za-z0-9_-]+)$/.exec(pathname);
      if(file&&['GET','HEAD'].includes(request.method))return await downloadDataset(file[1],request);
      const reading=/^\/api\/local\/reader\/([A-Z0-9-]+)\/(info|image|text)(?:\/(\d+))?$/.exec(pathname);
      if(reading&&request.method==='GET')return await renderPdf(reading[1],reading[2],Number(reading[3]));
      return json({error:'Local workspace route not found.'},404);
    }catch(error){
      if(error.status===503)return json({error:error.message},503);
      if(error.code==='ENOENT')return json({error:'The PDF renderer is unavailable. The Docker image installs Poppler.'},503);
      console.error('Local content request failed',pathname.split('/').slice(0,4).join('/'),error.code||error.name);
      return json({error:'Could not open this item. Try downloading the original PDF from the reader toolbar.'},422);
    }
  };
}

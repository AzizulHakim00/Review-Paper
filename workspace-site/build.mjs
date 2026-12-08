import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
const deps=['HttpError','aiSettings','askGroq','base64Url','clearGroqSettings','saveGroqSettings'];
const content=async(path)=>readFile(new URL(path,import.meta.url),'utf8');
const filenames=(await readdir(new URL('dist/',import.meta.url),{withFileTypes:true})).filter(e=>e.isFile()).map(e=>e.name).sort();
const assets={};
for (const name of filenames) {
  const contentType=types[name.slice(name.lastIndexOf('.'))];
  if(contentType) assets['/'+name]={body:await content('dist/'+name),contentType};
}
for(const path of ['/index.html','/app.js','/research.js','/writing.js','/styles.css','/research.css','/writing.css']){
  if(!assets[path]) throw new Error('Missing asset '+path);
}
// Bundle the pinned viewer as same-origin text assets, not an external CDN.
try {
  const root='node_modules/pdfjs-dist/legacy/build/';
  const [viewer,pdfWorker]=await Promise.all([content(root+'pdf.mjs'),content(root+'pdf.worker.mjs')]);
  assets['/pdfjs.mjs']={body:viewer,contentType:'text/javascript; charset=utf-8'};
  assets['/pdfjs-worker.mjs']={body:pdfWorker,contentType:'text/javascript; charset=utf-8'};
  console.log('Bundled the same-origin PDF.js reader.');
}catch(error){
  if(error.code!=='ENOENT')throw error;
  console.warn('PDF.js package missing; the native in-workspace viewer will be used. Run npm install to enable PDF.js.');
}
const catalog=JSON.parse(await content('data/catalog.json'));
const outline=await content('data/outline.md');
const pdfManifest=JSON.parse(await content('data/pdf-manifest.json'));
const seedDocs=JSON.parse(await content('data/sections.json'));
if(catalog.length<1||new Set(catalog.map(p=>p.id)).size!==catalog.length||seedDocs.length<1) throw new Error('Missing or duplicate research records');
let assistant=(await content('assistant.mjs')).replace(/^export /gm,'');
const server=(await content('server.mjs')).replace(/^import .* from "\.\/assistant\.mjs";\n/m,'').replace(/^export /gm,'');
const pdfs=await content('pdfs.mjs');
const workshop=await content('workshop.mjs');
const evidence=await content('evidence.mjs');
const bundle='const {'+deps.join(',')+'}=(()=>{\n'+assistant+'\nreturn {'+deps.join(',')+'};\n})();\n'+server+'\n'+pdfs+'\n'+workshop+'\n'+evidence+'\n'+
  'const handler=createHandler('+JSON.stringify({assets,catalog,seedDocs,outline,pdfManifest})+');\nexport default {fetch:handler,HttpError};\n';
const out=new URL('dist/server/',import.meta.url);
await mkdir(out,{recursive:true});
await writeFile(new URL('index.js',out),bundle);
console.log('Bundled '+catalog.length+' papers and '+seedDocs.length+' manuscript sections.');

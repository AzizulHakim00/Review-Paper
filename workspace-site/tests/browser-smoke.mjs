import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';

const base='http://127.0.0.1:4187',dir=await mkdtemp(join(tmpdir(),'fedtrace-browser-'));
const server=spawn(process.execPath,['local.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:'4187',WORKSPACE_DATA_DIR:dir},stdio:'inherit'});
let browser;
function testPdf(){
  const stream='BT /F1 16 Tf 45 240 Td (FedTRACE synthetic browser check) Tj ET';
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
  let pdf='%PDF-1.4\n';const offsets=[0];
  objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n';});
  const xref=Buffer.byteLength(pdf);pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf);
}
async function until(fn,description){for(let i=0;i<120;i++){if(await fn())return;await delay(250);}throw Error('Timed out: '+description);}
try{
  await until(async()=>{try{return (await fetch(base+'/health')).ok;}catch{return false;}},'server startup');
  const manifest=JSON.parse(await readFile('data/pdf-manifest.json','utf8'));
  const catalog=JSON.parse(await readFile('data/catalog.json','utf8'));
  const record=catalog.find(p=>!Object.hasOwn(manifest,p.id));
  assert.ok(record,'need an unaudited synthetic-test record');
  browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  page.on('pageerror',error=>console.error('Browser page error:',error.message));
  // Exercise the hosted browser renderer against the real local API and same-origin bundled assets.
  // This deliberately does not test the actual Cloudflare gateway.
  await page.route('**/health',route=>route.fulfill({json:{ok:true}}));
  await page.goto(base+'/#library');
  await page.locator('#bulk-pdf-import input[type=file]').setInputFiles({name:record.id+'_synthetic.pdf',mimeType:'application/pdf',buffer:testPdf()});
  await page.locator('#bulk-pdf-import input[name=rights]').check();
  await page.locator('#bulk-pdf-import button[type=submit]').click();
  await until(async()=>((await page.locator('#bulk-pdf-status').textContent())||'').includes('1 saved'),'bulk PDF upload');
  await page.getByRole('button',{name:'Refresh storage'}).click();
  await page.getByRole('button',{name:'Read PDF',exact:true}).click();
  await page.locator('.browser-reader-canvas').waitFor({timeout:30000});
  await page.locator('.page-reader [data-mode=text]').click();
  await until(async()=>((await page.locator('.reader-body').textContent())||'').includes('FedTRACE synthetic browser check'),'selectable PDF text');
  await page.locator('#close-pdf').click();
  console.log('PASS bulk upload, internal PDF canvas and selectable text');

  await page.locator('a[href="#figures"]').click();
  await page.locator('[data-figure-add]').waitFor();
  const before=await page.locator('[data-figure-node]').count();
  await page.locator('[data-figure-add]').click();
  assert.equal(await page.locator('[data-figure-node]').count(),before+1);
  await page.locator('[data-figure-undo]').click();
  assert.equal(await page.locator('[data-figure-node]').count(),before);
  await page.locator('[data-figure-redo]').click();
  assert.equal(await page.locator('[data-figure-node]').count(),before+1);
  await page.locator('[data-figure-duplicate]').click();
  assert.equal(await page.locator('[data-figure-node]').count(),before+2);
  await page.locator('[data-figure-save]').click();
  await until(async()=>((await page.locator('[data-figure-status]').textContent())||'')==='Saved','figure save');
  console.log('PASS figure creation, undo/redo, duplication and save');

  await page.locator('a[href="#manuscript"]').click();
  await page.locator('[data-draft-text]').waitFor();
  const text='Synthetic manuscript browser check';
  await page.locator('[data-draft-text]').fill(text);
  await page.locator('[data-save-doc]').click();
  await until(async()=>{const response=await fetch(base+'/api/state');const state=await response.json();return state.docs?.some(doc=>doc.html.includes(text));},'manuscript save');
  await page.reload();
  await page.locator('[data-draft-text]').waitFor();
  assert.ok((await page.locator('[data-draft-text]').textContent()).includes(text));
  console.log('PASS manuscript edit, save and reload');
}finally{
  await browser?.close();server.kill();await new Promise(resolve=>server.once('exit',resolve));await rm(dir,{recursive:true,force:true});
}

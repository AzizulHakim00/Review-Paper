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
  browser=await chromium.launch({headless:true, executablePath:process.env.FEDTRACE_CHROMIUM_PATH});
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
  await page.getByRole('searchbox',{name:'Find in this PDF'}).fill('Synthetic browser');
  await page.getByRole('button',{name:'Find',exact:true}).click();
  await page.getByRole('button',{name:'Page 1',exact:true}).click();
  const match=page.locator('.reader-body mark');
  assert.equal(await match.textContent(),'synthetic browser');
  await match.evaluate(mark=>{
    const range=document.createRange();
    range.selectNodeContents(mark);
    const selection=window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.getByRole('button',{name:'Save selected quote'}).click();
  await page.getByText('Saved to research notes for page 1.',{exact:true}).waitFor({timeout:6000});
  await until(async()=>{
    const response=await fetch(base+'/api/state');
    return (await response.json()).notes?.some(note=>note.paperId===record.id&&note.body==='PDF page 1\n\nsynthetic browser');
  },'page-linked quotation save');
  await page.locator('#close-pdf').click();
  console.log('PASS bulk upload, internal PDF canvas, PDF text search and page-linked quotation');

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

  await page.locator('a[href="#evidence"]').click();
  await page.getByRole('button',{name:'New entry'}).click();
  await page.getByLabel('Paper',{exact:true}).selectOption(record.id);
  await page.getByLabel('Main findings').fill('Synthetic evidence record');
  await page.getByLabel('Source page',{exact:true}).fill('1');
  await page.getByLabel('Verification status').selectOption('verified');
  await page.getByRole('button',{name:'Save evidence'}).click();
  await page.getByText('Evidence saved.',{exact:true}).waitFor();
  await page.reload();
  await page.getByLabel('Verification',{exact:true}).selectOption('verified');
  await page.getByRole('button',{name:'Edit entry'}).click();
  assert.equal(await page.getByLabel('Main findings').inputValue(),'Synthetic evidence record');
  const downloaded=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export CSV'}).click();
  const csv=await readFile(await (await downloaded).path(),'utf8');
  assert.ok(csv.includes('Synthetic evidence record')&&csv.includes('"Verified"'));
  console.log('PASS evidence entry, explicit verification, reload, filter and CSV export');
}finally{
  await browser?.close();server.kill();await new Promise(resolve=>server.once('exit',resolve));await rm(dir,{recursive:true,force:true});
}

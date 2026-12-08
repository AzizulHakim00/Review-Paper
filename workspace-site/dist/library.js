import {openLocalReader} from './local-desk.js';
import {matchPdf} from './pdf-import.js';
import {openBrowserReader} from './browser-reader.js';
const sizes = {
  references: 'Review examples & proposal',
  archives: 'Imported paper archive',
};

export function openPdf(app, id, title) {
  if (!/^(FTD-\d{3}|REF-\d{2}|PROJECT-\d{2})$/.test(id)) return;
  if(!app.ui.pdfIds?.has(id)){app.toast('This PDF is not confirmed in storage. Open the catalog or refresh the library.');return;}
  const dialog=document.getElementById('pdf-viewer');
  const path='/api/pdfs/'+id;
  const frame=dialog.querySelector('iframe');
  dialog.querySelector('h2').textContent=title;
  const original=dialog.querySelector('a');
  original.href=path;
  original.textContent='Original stored PDF (optional)';
  const note=dialog.querySelector('#pdf-note');
  note.hidden=!id.startsWith('FTD-')||app.state.user.role==='reader';
  note.onclick=()=>{dialog.close();app.openNote(id);};
  frame.title=title+' · PDF';
  frame.hidden=Boolean(app.ui.local);
  dialog.querySelector('.page-reader').hidden=!app.ui.local;
  if(!dialog.open)dialog.showModal();
  if(app.ui.local)openLocalReader(dialog,id,app);
  else {
    const saveQuote=note.hidden?undefined:({page,text})=>app.saveNote({
      id:crypto.randomUUID(),
      title:id+' · PDF page '+page,
      body:'PDF page '+page+'\n\n'+text,
      paperId:id,
      version:0,
    });
    void openBrowserReader(dialog,id,path,{saveQuote});
  }
}

export function renderLibrary(app) {
  const visible = app.data.referencePdfs ?? [];
  const list = app.data.papers.filter(p=>app.ui.pdfIds?.has(p.id));
  const search = String(app.ui.librarySearch ?? '').toLowerCase().trim();
  const topic=app.ui.libraryTopic ?? '';
  const topics=[...new Set(list.map(item=>item.topic).filter(Boolean))].sort();
  const found=list.filter(p=>(!topic||p.topic===topic)&&[p.id,p.title,p.topic,p.authors].join(' ').toLowerCase().includes(search));
  const pageCount=Math.max(1,Math.ceil(found.length/24));
  const page=Math.min(pageCount-1,app.ui.libraryPage ?? 0);
  const e=app.escape;
  app.main.innerHTML=`
    <header class="view-header desk-header"><div><p class="eyebrow">Reference collection</p><h1>PDF library</h1>
    <p class="muted">Read the archived full texts and review examples inside the Research Desk.</p></div><button class="btn" id="refresh-pdfs" type="button">Refresh storage</button></header>
    <div class="stack">
    ${app.ui.pdfInventoryError ? `<p class="callout" role="alert">PDF availability could not be checked: ${e(app.ui.pdfInventoryError)}. The catalog is preserved. Refresh storage to retry.</p>` : `<div class="desk-summary"><div><strong>${list.length}</strong><span>Papers with PDF</span></div><div><strong>${app.data.papers.length-list.length}</strong><span>Catalog records awaiting PDF</span></div><div><strong>${visible.filter(item=>app.ui.pdfIds?.has(item.id)).length}</strong><span>Reference PDFs</span></div></div>`}
    ${app.state.user.role==='owner'? `<section class="card stack"><h2>Import paper files</h2><p class="muted">Select extracted PDFs. Known archive files are matched by SHA-256; unlisted PDFs need a catalog ID in the filename. Import only authorized copies. Existing files are never overwritten.</p><form id="bulk-pdf-import" class="stack"><label class="field">PDF files<input name="files" type="file" multiple accept="application/pdf,.pdf" required></label><label><input type="checkbox" name="rights" required> I have permission to store and share these copies with this research team.</label><button class="btn btn-primary" type="submit" ${app.ui.pdfInventoryError?'disabled':''}>Import selected PDFs</button></form><p id="bulk-pdf-status" role="status"></p><ul id="bulk-pdf-results"></ul></section>`:''}
    <section class="card stack"><h2>${sizes.references}</h2><div class="pdf-reference-grid">
    ${visible.map(item=>`<button class="btn source-tile" type="button" data-ref="${e(item.id)}" ${app.ui.pdfIds?.has(item.id)?'':'disabled'}>
      <span class="badge">${e(item.id)}</span><strong>${e(item.title)}</strong><span class="muted">${app.ui.pdfIds?.has(item.id)?e(item.pages)+' pages':'PDF unavailable'}</span></button>`).join('')}
    </div></section>
    <section class="card stack"><div class="row"><h2>${sizes.archives}</h2><span class="badge">${list.length} stored</span></div>
    <form class="row" id="library-filter"><label class="field">Find a stored PDF<input type="search" name="keyword" value="${e(app.ui.librarySearch ?? '')}" placeholder="Title, paper ID or topic"></label><label class="field">Topic<select name="topic"><option value="">All topics</option>${topics.map(value=>`<option value="${e(value)}" ${topic===value?'selected':''}>${e(value.replaceAll('-',' '))}</option>`).join('')}</select></label><button class="btn" type="submit">Search</button></form>
    ${found.slice(page*24,(page+1)*24).map(item=>`<div class="pdf-list-row"><div><span class="badge">${e(item.id)}</span> <strong>${e(item.title)}</strong></div><button class="btn" type="button" data-ref="${e(item.id)}">Read PDF</button></div>`).join('') || (app.ui.local && !list.length ? '<div class="desk-empty"><h3>Import your first paper archive</h3><p>Copy your ZIPs into <code>imports/papers</code>, then run the setup script or the Docker import command.</p></div>' : '<p class="muted">No stored PDFs match this view.</p>')}
    <div class="row"><button class="btn" type="button" id="pdf-prev" ${page===0?'disabled':''}>Previous</button><span class="muted">Page ${page+1} of ${pageCount}</span><button class="btn" type="button" id="pdf-next" ${page+1>=pageCount?'disabled':''}>Next</button></div>
    </section></div>`;
  const refresh=document.getElementById('refresh-pdfs');
  refresh.onclick=async()=>{refresh.disabled=true;try{await app.refreshPdfInventory();if(refresh.isConnected)renderLibrary(app);}finally{refresh.disabled=false;}};
  const importForm=document.getElementById('bulk-pdf-import');
  if(importForm)importForm.onsubmit=async event=>{
    event.preventDefault();
    const files=[...importForm.elements.files.files],button=importForm.querySelector('button');
    const status=document.getElementById('bulk-pdf-status'),results=document.getElementById('bulk-pdf-results');
    if(!importForm.elements.rights.checked||!files.length)return;
    button.disabled=true;refresh.disabled=true;results.replaceChildren();
    let saved=0,skipped=0;
    const report=(file,message)=>{const row=document.createElement('li');row.textContent=file.name+': '+message;results.append(row);};
    try{
      const {entries}=await app.request('/api/pdf-import-manifest',undefined,'GET');
      const ids=new Set([...app.data.papers,...visible].map(item=>item.id));
      for(let i=0;i<files.length;i++){
        if(!importForm.isConnected)break;
        const file=files[i];status.textContent='Checking '+(i+1)+' of '+files.length+'…';
        try{
          if(file.size<12||file.size>25*1024*1024)throw Error('Invalid size (25 MB maximum).');
          const bytes=await file.arrayBuffer();
          if(new TextDecoder().decode(bytes.slice(0,8)).slice(0,5)!=='%PDF-')throw Error('Not a PDF.');
          const sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
          const id=matchPdf({name:file.name,size:file.size,sha},entries,ids);
          if(app.ui.pdfIds.has(id)){skipped++;report(file,id+' already stored');continue;}
          await app.uploadPdf(id,file);saved++;report(file,id+' saved');
        }catch(error){skipped++;report(file,error.message);}
      }
      status.textContent=saved+' saved; '+skipped+' skipped or failed. Refresh storage to update the displayed list.';
    }catch(error){status.textContent='Import stopped: '+error.message;}
    finally{button.disabled=false;refresh.disabled=false;}
  };
  const byId=new Map([...visible,...list].map(item=>[item.id,item]));
  app.main.querySelectorAll('[data-ref]').forEach(button=>button.onclick=()=>{const item=byId.get(button.dataset.ref);openPdf(app,item.id,item.title);});
  document.getElementById('library-filter').onsubmit=e=>{e.preventDefault();const form=new FormData(e.target);app.ui.librarySearch=form.get('keyword');app.ui.libraryTopic=form.get('topic');app.ui.libraryPage=0;renderLibrary(app);};
  document.getElementById('pdf-prev').onclick=()=>{app.ui.libraryPage=Math.max(0,page-1);renderLibrary(app);};
  document.getElementById('pdf-next').onclick=()=>{app.ui.libraryPage=Math.min(pageCount-1,page+1);renderLibrary(app);};
}

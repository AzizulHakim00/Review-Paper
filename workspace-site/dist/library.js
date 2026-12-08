import {openLocalReader} from './local-desk.js';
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
  else frame.src=path;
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
  const byId=new Map([...visible,...list].map(item=>[item.id,item]));
  app.main.querySelectorAll('[data-ref]').forEach(button=>button.onclick=()=>{const item=byId.get(button.dataset.ref);openPdf(app,item.id,item.title);});
  document.getElementById('library-filter').onsubmit=e=>{e.preventDefault();const form=new FormData(e.target);app.ui.librarySearch=form.get('keyword');app.ui.libraryTopic=form.get('topic');app.ui.libraryPage=0;renderLibrary(app);};
  document.getElementById('pdf-prev').onclick=()=>{app.ui.libraryPage=Math.max(0,page-1);renderLibrary(app);};
  document.getElementById('pdf-next').onclick=()=>{app.ui.libraryPage=Math.min(pageCount-1,page+1);renderLibrary(app);};
}

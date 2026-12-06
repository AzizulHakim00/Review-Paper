const sizes = {
  references: 'Review examples & proposal',
  archives: 'Imported paper archive',
};

export function openPdf(app, id, title) {
  if (!/^(FTD-\d{3}|REF-\d{2}|PROJECT-\d{2})$/.test(id)) return;
  const dialog=document.getElementById('pdf-viewer');
  const path='/api/pdfs/'+id;
  const frame=dialog.querySelector('iframe');
  dialog.querySelector('h2').textContent=title;
  dialog.querySelector('a').href=path;
  const note=dialog.querySelector('#pdf-note');
  note.hidden=!id.startsWith('FTD-')||app.state.user.role==='reader';
  note.onclick=()=>{dialog.close();app.openNote(id);};
  frame.title=title+' · PDF';
  frame.src=path;
  if(!dialog.open)dialog.showModal();
}

export function renderLibrary(app) {
  const visible = app.data.referencePdfs ?? [];
  const list = app.data.papers.filter(p=>app.ui.pdfIds?.has(p.id));
  const search = String(app.ui.librarySearch ?? '').toLowerCase().trim();
  const found=list.filter(p=>[p.id,p.title,p.topic,p.authors].join(' ').toLowerCase().includes(search));
  const pageCount=Math.max(1,Math.ceil(found.length/24));
  const page=Math.min(pageCount-1,app.ui.libraryPage ?? 0);
  const e=app.escape;
  app.main.innerHTML=`
    <header class="view-header"><div><p class="eyebrow">Reference collection</p><h1>PDF library</h1>
    <p class="muted">Read the archived full texts and review examples inside the Research Desk.</p></div></header>
    <div class="stack">
    <section class="card stack"><h2>${sizes.references}</h2><div class="pdf-reference-grid">
    ${visible.map(item=>`<button class="btn source-tile" type="button" data-ref="${e(item.id)}" ${app.ui.pdfIds?.has(item.id)?'':'disabled'}>
      <span class="badge">${e(item.id)}</span><strong>${e(item.title)}</strong><span class="muted">${app.ui.pdfIds?.has(item.id)?e(item.pages)+' pages':'PDF unavailable'}</span></button>`).join('')}
    </div></section>
    <section class="card stack"><div class="row"><h2>${sizes.archives}</h2><span class="badge">${list.length} stored</span></div>
    <form class="row" id="library-filter"><label class="field">Find a stored PDF<input type="search" name="keyword" value="${e(app.ui.librarySearch ?? '')}" placeholder="Title, paper ID or topic"></label><button class="btn" type="submit">Search</button></form>
    ${found.slice(page*24,(page+1)*24).map(item=>`<div class="pdf-list-row"><div><span class="badge">${e(item.id)}</span> <strong>${e(item.title)}</strong></div><button class="btn" type="button" data-ref="${e(item.id)}">Read PDF</button></div>`).join('') || '<p class="muted">No stored PDFs match this view.</p>'}
    <div class="row"><button class="btn" type="button" id="pdf-prev" ${page===0?'disabled':''}>Previous</button><span class="muted">Page ${page+1} of ${pageCount}</span><button class="btn" type="button" id="pdf-next" ${page+1>=pageCount?'disabled':''}>Next</button></div>
    </section></div>`;
  const byId=new Map([...visible,...list].map(item=>[item.id,item]));
  app.main.querySelectorAll('[data-ref]').forEach(button=>button.onclick=()=>{const item=byId.get(button.dataset.ref);openPdf(app,item.id,item.title);});
  document.getElementById('library-filter').onsubmit=e=>{e.preventDefault();app.ui.librarySearch=new FormData(e.target).get('keyword');app.ui.libraryPage=0;renderLibrary(app);};
  document.getElementById('pdf-prev').onclick=()=>{app.ui.libraryPage=Math.max(0,page-1);renderLibrary(app);};
  document.getElementById('pdf-next').onclick=()=>{app.ui.libraryPage=Math.min(pageCount-1,page+1);renderLibrary(app);};
}

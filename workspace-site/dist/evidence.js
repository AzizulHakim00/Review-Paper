const fields = [
  ['studyDesign', 'Study design'], ['clinicalDomain', 'Clinical domain'], ['dataset', 'Dataset'],
  ['model', 'Language model'], ['federatedApproach', 'Federated approach'], ['privacy', 'Privacy mechanism'],
  ['distillation', 'Distillation method'], ['clinicalRisk', 'Clinical risk'], ['harmMitigation', 'Harm mitigation'],
  ['calibration', 'Calibration method'], ['metrics', 'Evaluation metrics'], ['findings', 'Main findings'],
  ['limitations', 'Limitations'], ['researchQuestions', 'Research question mapping'],
  ['sourcePage', 'Source page'], ['quotation', 'Supporting quotation'],
];
const labels = {draft: 'Draft', verified: 'Verified'};

function downloadCsv(rows, papers) {
  const quote = value => {
    const cell = String(value ?? '');
    return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(cell) ? "'" : '') + cell.replaceAll('"','""') + '"';
  };
  const table = [['Paper ID', 'Title', 'Authors', 'Publication year', ...fields.map(([,label])=>label), 'Reviewer', 'Verification']];
  for (const item of rows) {
    const paper = papers.get(item.paperId);
    table.push([item.paperId, paper?.title, paper?.authors, paper?.year,
      ...fields.map(([key])=>item.body[key]), item.reviewer, labels[item.body.verification]]);
  }
  const data = '\uFEFF' + table.map(row=>row.map(quote).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([data],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;link.download = 'fedtrace-evidence.csv';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export async function renderEvidence(app) {
  const root = document.createElement('div');
  const esc = app.escape;
  const editable = app.state.user.role !== 'reader';
  const papers = new Map(app.data.papers.map(item=>[item.id,item]));
  root.className='stack';
  root.innerHTML=`<header class="view-header"><div><h1>Evidence matrix</h1></div>
    <button type="button" class="btn" data-csv disabled>Export CSV</button></header>
    <p data-load role="status">Loading evidence entries…</p>`;
  app.main.replaceChildren(root);
  const load = root.querySelector('[data-load]');
  let entries;
  try { ({entries} = await app.request('/api/evidence', undefined, 'GET')); }
  catch (error) { load.textContent = error.message;return; }
  if (!root.isConnected) return;
  load.remove();
  root.insertAdjacentHTML('beforeend',`<div class="card stack">
    <div class="row"><label class="field">Search evidence<input type="search" data-filter></label>
    <label class="field">Verification<select data-verification aria-label="Verification"><option value="">All statuses</option><option value="draft">Draft</option><option value="verified">Verified</option></select></label>
    <label class="field">Sort by<select data-sort aria-label="Sort by"><option value="recent">Most recent</option><option value="paper">Paper ID</option><option value="title">Title</option></select></label>
    ${editable?'<button type="button" class="btn btn-primary" data-new>New entry</button>':''}</div>
    <div data-entries class="stack"></div></div><div data-editor></div>`);
  const filtered = () => {
    const term = root.querySelector('[data-filter]').value.trim().toLowerCase();
    const status = root.querySelector('[data-verification]').value;
    const sort = root.querySelector('[data-sort]').value;
    const rows = entries.filter(item=>{
      const paper = papers.get(item.paperId);
      return (!status || item.body.verification===status) &&
        [item.paperId,paper?.title,paper?.authors,item.reviewer,...Object.values(item.body)].join(' ').toLowerCase().includes(term);
    });
    if(sort==='paper')rows.sort((left,right)=>left.paperId.localeCompare(right.paperId));
    if(sort==='title')rows.sort((left,right)=>(papers.get(left.paperId)?.title||'').localeCompare(papers.get(right.paperId)?.title||''));
    return rows;
  };
  const list = root.querySelector('[data-entries]');
  const editor = root.querySelector('[data-editor]');
  const exportButton = root.querySelector('[data-csv]');
  function paint(){
    const rows = filtered();
    list.innerHTML=rows.map(item=>`<div class="pdf-list-row"><div><span class="badge">${esc(item.paperId)}</span>
      <strong>${esc(papers.get(item.paperId)?.title)}</strong><div class="muted">${esc(labels[item.body.verification])} · ${esc(item.reviewer)}</div></div>
      <button class="btn" type="button" data-entry="${esc(item.id)}">${editable?'Edit entry':'View entry'}</button></div>`).join('') ||
      '<p class="muted">No evidence entries match this view.</p>';
    exportButton.disabled=!rows.length;
  }
  function showEntry(item){
    const body=item?.body??{};
    const disabled=editable?'':'disabled';
    editor.innerHTML=`<form class="card stack"><h2>${item?'Evidence entry':'New evidence entry'}</h2>
      <label class="field">Paper<select name="paperId" aria-label="Paper" required ${disabled}><option value="">Choose a paper</option>
      ${[...papers.values()].map(paper=>`<option value="${esc(paper.id)}" ${paper.id===item?.paperId?'selected':''}>${esc(paper.id+' · '+paper.title)}</option>`).join('')}</select></label>
      ${fields.map(([key,label])=>`<label class="field">${esc(label)}<textarea name="${key}" rows="2" ${disabled}>${esc(body[key])}</textarea></label>`).join('')}
      <label class="field">Verification status<select name="verification" aria-label="Verification status" ${disabled}>
      <option value="draft">Draft</option><option value="verified" ${body.verification==='verified'?'selected':''}>Verified</option></select></label>
      <div class="row">${editable?'<button type="submit" class="btn btn-primary">Save evidence</button>':''}
      <button type="button" class="btn" data-close>Close</button></div><p role="status"></p></form>`;
    const form=editor.querySelector('form');
    form.querySelector('[data-close]').onclick=()=>editor.replaceChildren();
    form.elements.paperId.focus();
    if(!editable)return;
    form.onsubmit=async event=>{
      event.preventDefault();
      const save=form.querySelector('[type=submit]');
      save.disabled=true;
      const payload=Object.fromEntries(new FormData(form));
      const paperId=payload.paperId;
      delete payload.paperId;
      try{
        const saved=await app.request('/api/evidence',{id:item?.id??crypto.randomUUID(),version:item?.version??0,paperId,body:payload});
        entries=[saved,...entries.filter(entry=>entry.id!==saved.id)];
        paint();showEntry(saved);
        editor.querySelector('[role=status]').textContent='Evidence saved.';
      }catch(error){form.querySelector('[role=status]').textContent=error.message;save.disabled=false;}
    };
  }
  root.querySelector('[data-new]')?.addEventListener('click',()=>showEntry());
  list.addEventListener('click',event=>{
    const id=event.target.closest('[data-entry]')?.dataset.entry;
    if(id)showEntry(entries.find(item=>item.id===id));
  });
  root.querySelector('[data-filter]').oninput=paint;
  root.querySelector('[data-verification]').onchange=paint;
  root.querySelector('[data-sort]').onchange=paint;
  exportButton.onclick=()=>downloadCsv(filtered(),papers);
  paint();
}

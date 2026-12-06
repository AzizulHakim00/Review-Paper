function csvCell(value){
  const raw=String(value??'');
  return '"'+(/^[\t\r\n ]*[=+@-]/.test(raw)?"'":'')+raw.replaceAll('"','""')+'"';
}

function downloadCsv(records){
  const cells=[["Database","Search date","Exact query","Filters","Records retrieved","Notes","Saved by"],...records.map(item=>[item.body.database,item.body.date,item.body.query,item.body.filters,item.body.records,item.body.notes,item.author])];
  const href=URL.createObjectURL(new Blob(['\uFEFF',cells.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=href;link.download='FedTRACE-Dx_search_log.csv';link.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
}

export function renderSearchLog(app){
  const e=app.escape;
  const guard=Symbol();
  app.ui.searchLogGuard=guard;
  app.main.innerHTML='<div class="view-header"><div><p class="eyebrow">Review methods</p><h1>Search log</h1><p class="muted">Record the exact searches the team ran and keep the retrieval trail with the manuscript.</p></div></div><div id="review-search-log" class="stack"><p class="boot" role="status">Opening search log…</p></div>';
  const container=document.getElementById('review-search-log');
  let records=[];
  const writable=app.state.user.role!=='reader';
  function paint(){
    if(!container.isConnected || app.ui.searchLogGuard!==guard)return;
    const row=records.find(x=>x.id===app.ui.editSearch);
    const body=row?.body ?? {};
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const total=records.reduce((acc,item)=>acc+item.body.records,0);
    container.innerHTML=`
      <div class="search-run-grid">
        <section class="card stack">
          <div class="row"><h2>Saved searches</h2><span class="badge">${records.length} runs</span><span class="badge">${total.toLocaleString()} retrieved</span></div>
          <p class="muted">Retrieval totals are before deduplication and screening.</p>
          <div><button class="btn" type="button" id="search-export" ${records.length?'':'disabled'}>Export CSV</button></div>
          ${records.map(item=>`<article class="pdf-list-row"><div><h3>${e(item.body.database)} · ${e(item.body.date)}</h3>
            <p class="muted">${item.body.records.toLocaleString()} retrieved · ${e(item.author)}</p><details><summary>Exact search and filters</summary><p class="search-query">${e(item.body.query)}</p><p class="muted">${e(item.body.filters)}</p><p>${e(item.body.notes)}</p></details></div>
            ${writable?`<button class="btn" type="button" data-search-edit="${e(item.id)}">Edit</button>`:''}</article>`).join('') || '<p class="muted">No searches have been recorded.</p>'}
        </section>
        ${writable?`<form class="card stack" id="search-run"><div class="row"><h2>${row?'Edit search':'Record a search'}</h2>${row?'<button class="btn" type="button" id="search-new">New search</button>':''}</div>
          <label class="field">Database<input name="database" required maxlength="80" list="review-databases" value="${e(body.database??'')}" placeholder="IEEE Xplore"></label>
          <datalist id="review-databases"><option>IEEE Xplore</option><option>PubMed</option><option>Scopus</option><option>Web of Science</option><option>ACM Digital Library</option></datalist>
          <div class="row"><label class="field">Search date<input type="date" name="date" required value="${e(body.date??date)}"></label><label class="field">Records retrieved<input type="number" name="records" min="0" max="10000000" required value="${e(body.records??'')}"></label></div>
          <label class="field">Exact query<textarea name="query" required rows="4" maxlength="10000" placeholder="Paste the query as executed">${e(body.query??'')}</textarea></label>
          <label class="field">Filters and coverage<input name="filters" maxlength="1500" value="${e(body.filters??'')}" placeholder="Years, document types, languages"></label>
          <label class="field">Notes<textarea name="notes" rows="2" maxlength="2500" placeholder="Export filename or search details">${e(body.notes??'')}</textarea></label>
          <div class="row"><button class="btn btn-primary" type="submit">Save search</button><a href="https://ieeexplore.ieee.org/search/advanced" target="_blank" rel="noopener noreferrer">Open IEEE Xplore</a></div>
          <p id="search-run-status" class="muted" role="status"></p></form>`:''}
      </div>`;
    document.getElementById('search-export').onclick=()=>downloadCsv(records);
    for(const button of container.querySelectorAll('[data-search-edit]'))button.onclick=()=>{app.ui.editSearch=button.dataset.searchEdit;paint();document.querySelector('#search-run input')?.focus();};
    const fresh=document.getElementById('search-new');
    if(fresh)fresh.onclick=()=>{app.ui.editSearch=null;paint();};
    const form=document.getElementById('search-run');
    if(form)form.onsubmit=async(event)=>{
      event.preventDefault();
      const submit=form.querySelector('[type="submit"]');
      const status=document.getElementById('search-run-status');
      submit.disabled=true;
      status.textContent='Saving search…';
      const fields=Object.fromEntries(new FormData(form));
      try{
        const saved=await app.request('/api/workshop',{id:row?.id??crypto.randomUUID(),kind:'search',title:String(fields.database).trim(),body:{...fields,records:Number(fields.records)},version:row?.version??0});
        records=[saved,...records.filter(x=>x.id!==saved.id)];
        app.ui.editSearch=null;
        paint();app.toast('Search saved.');
      }catch(error){status.textContent=error.message;submit.disabled=false;}
    };
  }
  app.request('/api/workshop',undefined,'GET').then(result=>{records=result.records.filter(row=>row.kind==='search');paint();}).catch(error=>{if(container.isConnected)container.textContent=error.message;});
}

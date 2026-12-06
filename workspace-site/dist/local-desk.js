const active=new WeakMap();

export function closeLocalReader(dialog){
  const current=active.get(dialog);
  if(current){
    current.controller?.abort();
    if(current.image)URL.revokeObjectURL(current.image);
    active.delete(dialog);
  }
  const root=dialog.querySelector('.page-reader');
  if(root)root.replaceChildren();
}

export async function openLocalReader(dialog,id,app) {
  closeLocalReader(dialog);
  const root=dialog.querySelector('.page-reader');
  const base='/api/local/reader/'+encodeURIComponent(id);
  const state={page:1,pages:1,mode:'image'};
  active.set(dialog,state);
  root.innerHTML=`
    <div class="reader-controls">
      <div class="reader-tabs" role="group" aria-label="Reading mode">
        <button class="btn" type="button" data-mode="image" aria-pressed="true">Page</button>
        <button class="btn" type="button" data-mode="text" aria-pressed="false">Text</button>
      </div>
      <form class="reader-pages" aria-label="Page navigation">
        <button class="btn" type="button" data-go="-1" aria-label="Previous page">‹</button>
        <label class="sr-only" for="reader-page">Page number</label><input id="reader-page" type="number" min="1" value="1" required>
        <span data-total>of …</span>
        <button class="btn" type="button" data-go="1" aria-label="Next page">›</button>
      </form>
    </div>
    <section class="reader-body" aria-label="Paper content"><p class="reader-message" role="status">Opening the stored paper…</p></section>`;
  const body=root.querySelector('.reader-body');
  const input=root.querySelector('#reader-page');
  const actions=[...root.querySelectorAll('[data-go]')];
  const modes=[...root.querySelectorAll('[data-mode]')];
  actions.forEach(button=>button.disabled=true);
  modes.forEach(button=>button.disabled=true);
  function message(text, retry){
    const el=document.createElement('p');el.className='reader-message';el.setAttribute('role','status');el.textContent=text;
    if(retry){const button=document.createElement('button');button.type='button';button.className='btn';button.textContent='Retry';button.onclick=retry;el.append(button);}
    body.replaceChildren(el);
  }
  async function fetchContent(path,signal){
    const response=await fetch(base+path,{signal,credentials:'same-origin'});
    if(!response.ok){const result=await response.json().catch(()=>({}));throw Error(result.error||'The reader could not open this content.');}
    return response;
  }
  async function showPage(){
    state.controller?.abort();
    if(state.image){URL.revokeObjectURL(state.image);state.image=null;}
    const controller=state.controller=new AbortController();
    const {mode,page}=state;
    input.value=page;
    actions[0].disabled=page<=1;actions[1].disabled=page>=state.pages;
    modes.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
    message(mode==='text'?'Extracting selectable text…':'Rendering page '+page+'…');
    try{
      const response=await fetchContent('/'+mode+'/'+page,controller.signal);
      const output=mode==='image'?await response.blob():await response.json();
      if(controller.signal.aborted||active.get(dialog)!==state)return;
      if(mode==='image'){
        const image=document.createElement('img');image.className='reader-page-image';image.alt='Rendered paper page '+page;
        image.src=state.image=URL.createObjectURL(output);
        image.onerror=()=>{if(active.get(dialog)===state)message('Cannot display this page.',showPage);};
        body.replaceChildren(image);
      }else if(output.text){
        const label=document.createElement('p');label.className='reader-text-label';
        label.textContent=output.method==='ocr'?'English OCR · Verify quotations against the page.':'Selectable text · Check equations and tables against the page.';
        const text=document.createElement('pre');text.className='reader-page-text';text.textContent=output.text;
        body.replaceChildren(label,text);
      }else message('No text was detected on this page. Switch to Page to read its image.');
      body.scrollTop=0;
    }catch(error){if(!controller.signal.aborted&&active.get(dialog)===state)message(error.message,showPage);}
  }
  const controller=state.controller=new AbortController();
  try{
    const {pages}=await (await fetchContent('/info',controller.signal)).json();
    if(controller.signal.aborted||active.get(dialog)!==state)return;
    state.pages=pages;
    input.max=pages;
    root.querySelector('[data-total]').textContent='of '+pages;
    actions.forEach(button=>button.onclick=()=>{state.page+=Number(button.dataset.go);showPage();});
    modes.forEach(button=>{button.disabled=false;button.onclick=()=>{state.mode=button.dataset.mode;showPage();};});
    root.querySelector('form').onsubmit=event=>{event.preventDefault();if(input.checkValidity()){state.page=Number(input.value);showPage();}};
    input.addEventListener('change',()=>{if(input.checkValidity()){state.page=Number(input.value);showPage();}});
    showPage();
  }catch(error){if(!controller.signal.aborted)message(error.message,()=>openLocalReader(dialog,id,app));}
}

function size(value) {
  if(value<1024)return value+' B';
  const units=['KB','MB','GB','TB'];let index=0;value/=1024;
  while(value>=1024&&index<units.length-1){value/=1024;index++;}
  return new Intl.NumberFormat('en',{maximumFractionDigits:1}).format(value)+' '+units[index];
}

export function renderDatasets(app) {
  const id=Symbol();
  app.ui.datasetsRequest=id;
  app.main.innerHTML=`<div class="desk-header"><p class="eyebrow">Shared research data</p><h1>Datasets</h1><p class="muted">Versioned research files shared from your host PC.</p></div>
  <section class="card desk-list" aria-label="Dataset files"><div class="desk-list-head"><h2>Available files</h2><button class="btn" type="button" id="reload-datasets">Refresh</button></div>
  <div id="dataset-results" role="status"><p class="muted">Checking the datasets folder…</p></div></section>`;
  app.main.querySelector('#reload-datasets').onclick=()=>renderDatasets(app);
  const results=app.main.querySelector('#dataset-results');
  app.request('/api/local/datasets',undefined,'GET').then(({files})=>{
    if(app.ui.datasetsRequest!==id||!results.isConnected)return;
    if(!files.length){results.innerHTML='<div class="desk-empty"><h3>No dataset files are shared yet</h3><p>On the host PC, place approved ZIP, CSV, or documentation files in a versioned folder under <code>workspace-site/datasets</code>. Select Refresh after copying them.</p></div>';return;}
    results.innerHTML=files.map(file=>`<article class="desk-list-row"><div><strong>${app.escape(file.name)}</strong><small>${size(file.bytes)} · ${app.escape(app.formatDate(file.modifiedAt))}</small></div><a class="btn" href="/api/local/datasets/${encodeURIComponent(file.id)}">Download</a></article>`).join('');
  }).catch(error=>{if(results.isConnected)results.textContent=error.message;});
}

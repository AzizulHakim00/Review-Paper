// Optional same-origin PDF.js renderer. The native embedded viewer remains a fallback.
const active=new WeakMap();
const literalPattern=(query,flags)=>new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),flags);
const message=(root,text)=>{const p=document.createElement('p');p.className='reader-message';p.textContent=text;root.replaceChildren(p);};
export function closeBrowserReader(dialog){
  const s=active.get(dialog);if(!s)return;
  active.delete(dialog);dialog.querySelector('.page-reader').classList.remove('browser-pdf-reader');s.selectionListener?.abort();s.quote?.remove();s.render?.cancel();void s.task?.destroy().catch(()=>{});
}
export async function openBrowserReader(dialog,id,path,{saveQuote}={}){
  closeBrowserReader(dialog);
  const root=dialog.querySelector('.page-reader'),frame=dialog.querySelector('iframe');
  const s={page:1,zoom:1,mode:'page',revision:0,searchRevision:0};active.set(dialog,s);
  const current=()=>active.get(dialog)===s&&dialog.open;
  root.classList.add('browser-pdf-reader');root.hidden=false;frame.hidden=true;frame.removeAttribute('src');
  root.innerHTML='<div class="reader-controls browser-reader-controls"><div class="reader-tabs"><button class="btn" type="button" data-mode="page" aria-pressed="true">Page</button><button class="btn" type="button" data-mode="text" aria-pressed="false">Text</button></div><div class="reader-pages"><button class="btn" data-prev type="button" aria-label="Previous page">‹</button><label class="sr-only" for="browser-page">Page</label><input id="browser-page" type="number" min="1" value="1"><span data-total>of …</span><button class="btn" type="button" data-next aria-label="Next page">›</button></div><div class="reader-tabs"><button class="btn" type="button" data-smaller aria-label="Zoom out">−</button><span data-zoom>100%</span><button class="btn" type="button" data-larger aria-label="Zoom in">+</button></div><button class="btn" type="button" data-native>Native reader</button></div><div class="reader-search"><form data-find role="search" aria-label="Search this PDF"><label class="sr-only" for="pdf-find">Find in this PDF</label><input id="pdf-find" name="query" type="search" maxlength="200" placeholder="Find in this PDF" required><button class="btn" type="submit">Find</button></form><div data-search-status role="status"></div><div class="reader-matches" data-matches></div></div><section class="reader-body" aria-label="Paper content"></section>';
  const body=root.querySelector('.reader-body'),pageInput=root.querySelector('#browser-page');
  const controls=[...root.querySelectorAll('button,input')].filter(x=>!x.hasAttribute('data-native'));
  controls.forEach(x=>x.disabled=true);
  function fallback(){
    if(!current())return;closeBrowserReader(dialog);root.hidden=true;root.replaceChildren();frame.hidden=false;frame.src=path;
  }
  root.querySelector('[data-native]').onclick=fallback;
  const findForm=root.querySelector('[data-find]');
  const searchStatus=root.querySelector('[data-search-status]');
  const matches=root.querySelector('[data-matches]');
  const header=dialog.querySelector('.pdf-header');
  const quote=document.createElement('button');
  quote.type='button';quote.className='btn';quote.textContent='Save selected quote';quote.hidden=true;
  header.insertBefore(quote,header.querySelector('#close-pdf'));
  s.quote=quote;
  function captureSelection(){
    const selection=window.getSelection();
    if(selection&&!selection.isCollapsed&&body.contains(selection.anchorNode)&&body.contains(selection.focusNode)){
      s.selectedText=selection.toString().trim();
    }
  }
  if(saveQuote){
    s.selectionListener=new AbortController();
    document.addEventListener('selectionchange',captureSelection,{signal:s.selectionListener.signal});
    quote.onpointerdown=event=>{captureSelection();event.preventDefault();};
  }
  if(saveQuote)quote.onclick=async()=>{
    captureSelection();
    const text=s.selectedText;
    if(!text||text.length>24000){
      searchStatus.textContent='Select a passage of up to 24,000 characters.';
      return;
    }
    const page=s.page;
    quote.disabled=true;
    try{
      await saveQuote({page,text});
      if(current())searchStatus.textContent='Saved to research notes for page '+page+'.';
    }catch(error){
      if(current())searchStatus.textContent=error.message;
    }finally{quote.disabled=false;}
  };
  message(body,'Opening the stored paper…');
  try{
    const pdfjs=await import('/pdfjs.mjs');
    if(!current())return;
    pdfjs.GlobalWorkerOptions.workerSrc='/pdfjs-worker.mjs';
    s.task=pdfjs.getDocument({url:path,withCredentials:true,isEvalSupported:false,useWasm:false});
    s.doc=await s.task.promise;
    if(!current())return;
    const total=s.doc.numPages;
    try{s.page=Math.max(1,Math.min(total,Number(localStorage.getItem('fedtrace-reader-page:'+id))||1));}catch{}
    pageInput.max=total;root.querySelector('[data-total]').textContent='of '+total;
    async function pageText(page){
      const content=await page.getTextContent();
      return content.items.map(item=>('str' in item?item.str+(item.hasEOL?'\n':' '):'')).join('').trim();
    }
    function showText(pre,text){
      if(!text){
        pre.textContent='No selectable text on this page. Switch to Page to read it.';
        return;
      }
      const query=s.query;
      if(!query){pre.textContent=text;return;}
      const pattern=literalPattern(query,'giu');
      let offset=0;
      for(const match of text.matchAll(pattern)){
        const mark=document.createElement('mark');
        mark.textContent=match[0];
        pre.append(text.slice(offset,match.index),mark);
        offset=match.index+match[0].length;
      }
      pre.append(text.slice(offset));
    }
    async function render(){
      const revision=++s.revision;
      s.render?.cancel();s.render=null;
      pageInput.value=s.page;
      root.querySelector('[data-prev]').disabled=s.page<=1;
      root.querySelector('[data-next]').disabled=s.page>=total;
      root.querySelector('[data-zoom]').textContent=Math.round(s.zoom*100)+'%';
      root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===s.mode)));
      quote.hidden=true;
      s.selectedText='';
      message(body,'Opening page '+s.page+'…');
      try{
        const page=await s.doc.getPage(s.page);
        if(!current()||revision!==s.revision)return;
        if(s.mode==='text'){
          const text=await pageText(page);
          if(!current()||revision!==s.revision)return;
          const pre=document.createElement('pre');pre.className='reader-page-text';
          showText(pre,text);
          body.replaceChildren(pre);
          quote.hidden=!saveQuote||!text;
        }else{
          const base=page.getViewport({scale:1});
          const width=Math.max(250,Math.min(900,body.clientWidth-24))*s.zoom;
          const scale=Math.min(3,width/base.width);
          const viewport=page.getViewport({scale});
          const canvas=document.createElement('canvas');canvas.className='browser-reader-canvas';
          const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(16000000/(viewport.width*viewport.height)));
          canvas.width=Math.max(1,Math.floor(viewport.width*ratio));canvas.height=Math.max(1,Math.floor(viewport.height*ratio));
          canvas.style.width=Math.floor(viewport.width)+'px';canvas.style.height=Math.floor(viewport.height)+'px';
          const task=s.render=page.render({canvas,canvasContext:canvas.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});
          await task.promise;
          if(!current()||revision!==s.revision)return;
          s.render=null;body.replaceChildren(canvas);
        }
        body.scrollTop=0;
        try{localStorage.setItem('fedtrace-reader-page:'+id,String(s.page));}catch{}
      }catch(error){if(current()&&revision===s.revision)message(body,'Could not render this page. Try Native reader. '+error.message);}
    }
    function go(page){if(Number.isSafeInteger(page)&&page>=1&&page<=total){s.page=page;void render();}}
    findForm.onsubmit=async event=>{
      event.preventDefault();
      const query=findForm.elements.query.value.trim();
      if(!query)return;
      const revision=++s.searchRevision;
      const searching=()=>current()&&revision===s.searchRevision;
      s.query=query;
      const pattern=literalPattern(query,'iu');
      matches.replaceChildren();
      searchStatus.textContent='Searching PDF text…';
      let count=0,unreadable=0;
      for(let index=1;index<=total;index++){
        let text;
        try{text=await pageText(await s.doc.getPage(index));}
        catch{unreadable++;}
        if(!searching())return;
        if(!text||!pattern.test(text))continue;
        count++;
        if(count>100)continue;
        const button=document.createElement('button');
        button.className='btn';button.type='button';button.textContent='Page '+index;
        button.onclick=()=>{s.mode='text';go(index);};
        matches.append(button);
      }
      const result=count ? count+' matching '+(count===1?'page':'pages') : 'No matches in selectable PDF text.';
      searchStatus.textContent=result+(count>100?' Showing the first 100.':'')+(unreadable?' Could not read '+unreadable+' page(s).':'');
      if(s.mode==='text')void render();
    };
    controls.forEach(x=>x.disabled=false);
    root.querySelector('[data-prev]').onclick=()=>go(s.page-1);
    root.querySelector('[data-next]').onclick=()=>go(s.page+1);
    pageInput.onchange=()=>go(Number(pageInput.value));
    pageInput.onkeydown=e=>{if(e.key==='Enter')go(Number(pageInput.value));};
    root.querySelector('[data-smaller]').onclick=()=>{s.zoom=Math.max(.5,s.zoom-.25);void render();};
    root.querySelector('[data-larger]').onclick=()=>{s.zoom=Math.min(3,s.zoom+.25);void render();};
    root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{s.mode=b.dataset.mode;void render();});
    await render();
  }catch(error){if(current())fallback();}
}

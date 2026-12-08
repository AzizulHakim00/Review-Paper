import {closeLocalReader,renderDatasets} from './local-desk.js';
import {closeBrowserReader} from './browser-reader.js';
import { renderResearch } from './research.js';
import { renderWriting, flushWriting } from './writing.js';

import { renderFigures, flushFigures } from './figures.js';
import { openPdf, renderLibrary } from './library.js';
import { renderSearchLog } from './search-log.js';
import { renderEvidence } from './evidence.js';

const paths = {
  overview: ['Overview','<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'],
  papers: ['Papers','<rect x="3" y="5" width="4" height="14" rx="1"/><rect x="8" y="5" width="4" height="14" rx="1"/><path d="m14 6 4-1 3 13-4 1z"/>'],
  datasets: ['Datasets','<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 4 16 4 16 0V5M4 12v7c0 4 16 4 16 0v-7"/>'],
  library: ['PDF library','<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8"/>'],
  evidence: ['Evidence matrix','<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M10 9v11"/>'],
  searches: ['Search log','<circle cx="10" cy="10" r="5"/><path d="m14 14 6 6m-4-16h4m-4 4h4M4 20h8"/>'],
  figures: ['Figure studio','<rect x="2" y="3" width="7" height="6" rx="1"/><rect x="15" y="14" width="7" height="6" rx="1"/><path d="M9 6h9v8M2 17h8"/>'],
  notes: ['Notes','<path d="M14 20H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7z"/><path d="M14 20v-7h7M7 8h10M7 12h5"/>'],
  manuscript: ['Manuscript','<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8m-8 4h8"/>'],
  assistant: ['AI assistant','<path d="M12 2 14.4 9.6 22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4zM19 2v5m-2.5-2.5h5"/>'],
  guide: ['Getting started','<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 4.1 1.9c-1.1.8-1.6 1.1-1.6 2.6M12 16.5h.01"/>'],
  team: ['Team & settings','<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/><path d="M17 3.2a4 4 0 0 1 0 7.6"/>']
};
const extra = {
  search:'<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
  link:'<path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1m2 6a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  filter:'<path d="M4 7h16M7 12h10m-7 5h4"/>',
  external:'<path d="M13 4h7v7M20 4l-9 9m6 0v6H5V7h6"/>'
};
const el = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
const icon = (name) => '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name]?.[1] ?? extra[name] ?? extra.plus) + '</svg>';
const roleLabel = (role) => ({reader:'Reader',editor:'Editor',owner:'Owner',guest:'Guest'})[role] ?? 'Member';
const url = (v) => { try { const u=new URL(v); return u.protocol==='https:' || u.protocol==='http:' ? u.href : ''; } catch { return ''; } };
const time = (v) => { const d=new Date(v); return v && !isNaN(d.valueOf()) ? new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(d) : ''; };

function safeHtml(raw) {
  const input = document.createElement('template');
  input.innerHTML = String(raw ?? '');
  const out = document.createElement('div');
  const allowed = new Set(['P','BR','DIV','H1','H2','H3','H4','STRONG','B','EM','I','U','S','SUP','SUB','OL','UL','LI','BLOCKQUOTE','PRE','CODE','A','IMG','HR','TABLE','TBODY','THEAD','TR','TD','TH']);
  const drop = new Set(['SCRIPT','STYLE','SVG','MATH','IFRAME','OBJECT','EMBED','FORM','TEMPLATE','META','LINK','INPUT','BUTTON','AUDIO','VIDEO']);
  function copy(node,parent) {
    if (node.nodeType === Node.TEXT_NODE) { parent.append(document.createTextNode(node.data)); return; }
    if (node.nodeType !== Node.ELEMENT_NODE || drop.has(node.tagName)) return;
    if (!allowed.has(node.tagName)) { node.childNodes.forEach(child=>copy(child,parent)); return; }
    const element = document.createElement(node.tagName.toLowerCase());
    if (node.tagName==='A') {
      const href=url(node.getAttribute('href'));
      if (href) { element.href=href; element.target='_blank'; element.rel='noopener noreferrer'; }
    }
    if (node.tagName==='IMG') {
      const source = node.getAttribute('src') ?? '';
      if (!/^\/media\/[a-z0-9-]+$/i.test(source)) return;
      element.setAttribute('src',source);element.alt=node.getAttribute('alt') || 'Figure';
    }
    node.childNodes.forEach(child=>copy(child,element));
    parent.append(element);
  }
  input.content.childNodes.forEach(node=>copy(node,out));
  return out.innerHTML;
}
async function request(endpoint, data, method='POST') {
  const opts = data===undefined && method==='GET' ? { method } : {
    method,body:data instanceof FormData?data:JSON.stringify(data ?? {}),
    headers:data instanceof FormData?{}:{'Content-Type':'application/json'}
  };
  const response=await fetch(endpoint,{...opts,credentials:'same-origin',cache:'no-store'});
  const json=await response.json().catch(()=>({}));
  if (!response.ok) {
    const err=new Error(json.error?.message || json.message || (typeof json.error==='string'?json.error:'Request failed ('+response.status+').'));
    err.status=response.status;err.data=json;throw err;
  }
  return json;
}
function setItem(records, result, append = false) {
  const index=records.findIndex(r=>r.id===result.id);
  if (index===-1) { if(append) records.push(result); else records.unshift(result); } else records[index]=result;
  return result;
}
let toastTimer;
const app={
  main:el('main'),ui:{},data:{papers:[]},state:null,escape:esc,formatDate:time,icon,safeHtml,request,
  openPdf(id,title){openPdf(app,id,title);},
  openPaperSource(id){
    const paper=app.data.papers.find(p=>p.id===id);
    if(!paper){app.toast('Paper is not in this workspace catalog.');return;}
    if(app.ui.pdfIds?.has(id)){app.openPdf(id,paper.title);return;}
    app.ui.paperId=id;app.go('papers');
  },
  async refreshPdfInventory(){
    try {
      const result=await request('/api/pdfs',undefined,'GET');
      if(!Array.isArray(result.ids))throw new Error('Invalid PDF inventory.');
      app.ui.pdfIds=new Set(result.ids);app.ui.pdfInventoryError='';
    } catch(error) {
      app.ui.pdfIds=new Set();app.ui.pdfInventoryError=error.message||'Paper storage is unavailable.';
    }
  },
  async uploadPdf(id,file){
    const response=await fetch('/api/pdfs/'+encodeURIComponent(id),{method:'PUT',body:file,credentials:'same-origin',headers:{'Content-Type':'application/pdf'}});
    if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||'The PDF could not be uploaded.');}
    app.ui.pdfIds.add(id);
  },
  toast(message){ el('notice').textContent=message;el('notice').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el('notice').hidden=true;},4200);},
  go(view){ if(location.hash==='#'+view){ void navigate(view); } else { location.hash=view; } },
  openNote(paperId){ app.ui.notePaper=paperId;app.go('notes'); },
  openAssistant(input={}){ app.ui.aiContext=input;app.go('assistant'); },
  async saveDoc(doc){const result=await request('/api/docs',doc);return setItem(app.state.docs,result.doc ?? result,true);},
  async saveNote(note){const result=await request('/api/notes',note);return setItem(app.state.notes,result.note ?? result);},
  async deleteNote(note){await request('/api/notes/'+encodeURIComponent(note.id),{version:note.version},'DELETE');app.state.notes=app.state.notes.filter(n=>n.id!==note.id);},
  async reviewPaper(paperId,status,reason){const result=await request('/api/screen',{paperId,status,reason});app.state.screens[paperId]=result.screen ?? result;return app.state.screens[paperId];},
  async uploadImage(file){const form=new FormData();form.append('image',file);return (await request('/api/images',form)).url;}
};
let view='';
let routeQueue=Promise.resolve();
function renderShell() {
  const name=app.state?.user?.name ?? 'Research workspace';
  const role=app.state?.user?.role ?? 'guest';
  el('breadcrumb').textContent=paths[view]?.[0] ?? 'Research Desk';
  el('navigation').innerHTML=Object.entries(paths).filter(([key])=>key!=='datasets'||app.ui.local).map(([key,[label]])=>'<a class="side-link" href="#'+key+'" '+(key===view?'aria-current="page"':'')+'>'+icon(key)+esc(label)+'</a>').join('');
  el('who').innerHTML='<span class="avatar">'+esc(name.split(/\s+/).slice(0,2).map(x=>x[0]??'').join('').toUpperCase())+'</span><span><strong>'+esc(name)+'</strong><small>'+roleLabel(role)+'</small></span>';
  for(const link of el('navigation').querySelectorAll('a')) link.addEventListener('click',()=>setMenu(false));
}
function setMenu(open) { el('sidebar').classList.toggle('open',open);el('menu').setAttribute('aria-expanded',String(open)); }
function renderCurrent() {
  renderShell();
  if (app.state?.user?.role==='guest') { renderJoin();return; }
  if (['overview','papers','guide'].includes(view)) renderResearch(view,app);
  if (['notes','manuscript'].includes(view)) renderWriting(view,app);
  if (view==='figures') renderFigures(app);
  if (view==='library') renderLibrary(app);
  if (view==='evidence') void renderEvidence(app);
  if (view==='datasets'&&app.ui.local) renderDatasets(app);
  if (view==='searches') renderSearchLog(app);
  if (view==='assistant') renderAssistant();
  if (view==='team') renderTeam();
}
function navigate(candidate) {
  routeQueue=routeQueue.catch(()=>{}).then(async()=>{
    const next=paths[candidate]&&(candidate!=='datasets'||app.ui.local)?candidate:(app.ui.local?'library':'overview');
    if (['notes','manuscript'].includes(view)) {
      try {
        const saved=await flushWriting(app);
        if(saved===false) throw new Error('Finish saving the current edit before switching pages.');
      } catch(e) { app.toast(e.message);history.replaceState(null,'','#'+view);return; }
    }
    if (view==='figures') {
      try {
        if(await flushFigures(app)===false) throw new Error('Save the current figure before switching pages.');
      } catch(error) { app.toast(error.message);history.replaceState(null,'','#'+view);return; }
    }
    const changed=next!==view;
    view=next;
    renderCurrent();
    if(changed){window.scrollTo({top:0});app.main.focus({preventScroll:true});}
  });
  return routeQueue;
}
function showLookup() {
  if (!app.state || app.state.user.role==='guest') return;
  if (!el('lookup').open) el('lookup').showModal();
  el('lookup-query').value='';searchLookup();el('lookup-query').focus();
}
function searchLookup() {
  const terms=el('lookup-query').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results=app.data.papers.filter(p=>terms.every(t=>(p.id+' '+p.title+' '+p.topic).toLowerCase().includes(t))).slice(0,10);
  el('lookup-results').innerHTML=results.length?results.map(p=>'<button class="lookup-result" data-paper="'+p.id+'">'+esc(p.title)+'<small>'+p.id+' · '+esc(p.year)+'</small></button>').join(''):'<p class="card muted">No matching papers.</p>';
  el('lookup-results').querySelectorAll('[data-paper]').forEach(b=>b.onclick=()=>{
    app.ui.paperId=b.dataset.paper;el('lookup').close();app.go('papers');
  });
}
function renderJoin() {
  app.main.innerHTML='<div class="card stack gate"><p class="eyebrow">FedTRACE-Dx</p><h1>Join the research desk</h1><p class="muted">Enter the invite code from the workspace owner. You’ll join under your signed-in ChatGPT account.</p><form class="stack" id="join-form"><label class="field">Invite code<input name="code" required autocomplete="off"></label><div><button class="btn btn-primary" type="submit">Join workspace</button></div></form></div>';
  el('join-form').onsubmit=async(e)=>{
    e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;
    try { await request('/api/join',{code:new FormData(e.target).get('code')});app.state=await request('/api/state',undefined,'GET');await loadData();app.go('overview'); }
    catch(err){app.toast(err.message);b.disabled=false;}
  };
}
function renderTeam() {
  const owner=app.state.user.role==='owner';
  const members=app.state.members ?? [];
  app.main.innerHTML='<div class="view-header"><div><p class="eyebrow">Workspace access</p><h1>Team & settings</h1><p class="muted">Manage contributors and connect the research assistant.</p></div></div>'+
    '<div class="team-layout"><div class="stack"><section class="card stack"><h2>People</h2>'+
    (members.length?'<table class="member-table"><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody>'+members.map(m=>'<tr><td>'+esc(m.name ?? m.email ?? 'Member')+'</td><td>'+roleLabel(m.role)+'</td></tr>').join('')+'</tbody></table>':'<p class="muted">Your role is '+roleLabel(app.state.user.role)+'.</p>')+
    (app.ui.local?'<h3>Local team access</h3><p class="muted">The Docker host assigns owner, editor and reader credentials. Share the reader login for paper and dataset access.</p>':owner?'<h3>Invite someone</h3><p class="muted">'+(app.ui.independent?'Authorize the teammate in your Cloudflare Access policy, then give them a one-time workspace code.':'Share this Site with the teammate using its Share controls, then give them a one-time workspace code.')+' The code sets what they can do inside the desk.</p><form class="row" id="invite-form"><label class="field">Workspace role<select name="role"><option value="editor">Editor · write and screen</option><option value="reader">Reader · browse and read</option></select></label><button type="submit" class="btn btn-primary">Create invite code</button></form><div id="invite-result" aria-live="polite"></div>':'')+
    '</section><section class="card stack"><h2>Project sources</h2><div class="row"><a class="btn" target="_blank" rel="noopener" href="https://github.com/AzizulHakim00/Review-Paper">GitHub repository</a><a class="btn" target="_blank" rel="noopener" href="https://github.com/AzizulHakim00/Review-Paper/blob/main/protocol/review-protocol.md">Review protocol</a></div></section></div>'+
    '<section class="card stack"><div class="row"><h2>Groq assistant</h2><span class="badge">'+(app.state.aiConfigured?'Connected':'Setup required')+'</span></div>'+
    '<p class="muted">Assistant requests send the prompt, matching catalog metadata, and the draft text you choose to share to Groq.</p>'+
    (owner && app.state.aiConfigurable?'<form class="stack" id="ai-config"><label class="field">Groq API key<input name="apiKey" type="password" required autocomplete="new-password" placeholder="gsk_…"></label><div class="row"><button type="submit" class="btn btn-primary">Save API key</button><a href="https://console.groq.com/keys" target="_blank" rel="noopener">Groq Console</a></div></form>':
      '<p class="muted">'+(owner?'This deployment needs its runtime secret configured before a key can be saved from the desk.':'The workspace owner manages the API key.')+'</p>')+'</section></div>';
  if(el('invite-form')) el('invite-form').onsubmit=async(e)=>{
    e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;
    try{
      const invite=await request('/api/invites',{role:new FormData(e.target).get('role')});
      el('invite-result').innerHTML='<div class="callout stack"><div>Invite code <strong class="invite-code">'+esc(invite.code)+'</strong></div><div class="row"><button class="btn" type="button" id="copy-code">Copy code</button><span>Expires '+esc(time(invite.expiresAt))+'</span></div></div>';
      el('copy-code').onclick=()=>navigator.clipboard.writeText(invite.code).then(()=>app.toast('Invite code copied.')).catch(()=>app.toast('Select the code to copy it.'));
    }catch(err){app.toast(err.message);}finally{b.disabled=false;}
  };
  if(el('ai-config')) el('ai-config').onsubmit=async(e)=>{
    e.preventDefault();const form=e.target;const b=form.querySelector('button');b.disabled=true;
    try { const result=await request('/api/ai/config',{apiKey:new FormData(form).get('apiKey')});form.reset();app.state.aiConfigured=result.aiConfigured;app.toast('Groq API key saved.');renderTeam(); }
    catch(err){app.toast(err.message);b.disabled=false;}
  };
}
function proposalMarkup(item,i) {
  if(item.role!=='assistant' || app.state.user.role==='reader') return '';
  if(!item.proposal) return '<div><button type="button" class="btn" data-note="'+i+'" '+(item.noted?'disabled':'')+'>'+(item.noted?'Saved as note':'Save as note')+'</button></div>';
  return '<div class="card stack"><h3>Suggested draft addition</h3><div class="message">'+esc(item.proposal.text)+'</div><div class="row"><button type="button" class="btn btn-primary" data-apply="'+i+'" '+(item.applied?'disabled':'')+'>'+(item.applied?'Added to draft':'Add to draft')+'</button><button type="button" class="btn" data-note="'+i+'" '+(item.noted?'disabled':'')+'>'+(item.noted?'Saved as note':'Save as note')+'</button></div></div>';
}
const promptExamples=['Explain how I should screen my first paper.','Find catalog candidates for risk calibration and abstention.','Explain the difference between clinical harm and hallucination.','Draft a paragraph describing the review scope.'];
function renderAssistant() {
  const threads=app.ui.chat ??= [];
  const ctx=app.ui.aiContext ?? {};
  const canUse=app.state.aiConfigured && app.state.user.role!=='reader';
  const waiting=!!app.ui.asking;
  app.main.innerHTML='<div class="view-header"><div><p class="eyebrow">Research support</p><h1>AI assistant</h1><p class="muted">Find relevant papers, clarify the review method, or draft text to add to your manuscript.</p></div></div><div class="assistant-layout"><section class="card stack">'+
    (!canUse?'<div class="callout">'+(app.state.user.role==='reader'?'The assistant is available to workspace editors.':'The workspace owner can connect Groq in <a href="#team">Team & settings</a>.')+'</div>':'')+
    '<div class="messages" id="ai-messages" aria-live="polite">'+(threads.length?threads.map((item,i)=>'<div class="stack"><div class="message" data-role="'+item.role+'"><strong>'+(item.role==='user'?'You':'Research assistant')+'</strong><br>'+esc(item.text)+'</div>'+
    (item.sources?.length?'<div class="citation-list">'+item.sources.map(s=>'<button type="button" class="btn" data-ai-paper="'+esc(s.id)+'" title="'+esc(s.title)+'">'+esc(s.id)+(app.ui.pdfIds?.has(s.id)?' · Read PDF':' · Catalog')+'</button>').join('')+'</div>':'')+proposalMarkup(item,i)+'</div>').join(''):'<p class="muted">Ask about an FTD paper ID, a topic, or how to develop an evidence-backed paragraph.</p>')+
    (waiting?'<p class="row muted"><span class="spinner"></span>Searching the catalog and preparing a response…</p>':'')+'</div>'+
    '<form id="ask-form" class="stack"><label class="field">Manuscript context<select name="docId"><option value="">Catalog and review guide</option>'+app.state.docs.map(d=>'<option value="'+esc(d.id)+'" '+(ctx.docId===d.id?'selected':'')+'>'+esc(d.title)+'</option>').join('')+'</select></label>'+
    (ctx.selection?'<p class="callout">'+esc(ctx.selection.slice(0,190))+(ctx.selection.length>190?'…':'')+'</p>':'')+
    '<label class="field">Your question<textarea id="ai-input" name="message" rows="3" maxlength="3500" required placeholder="Ask a question about your review…">'+esc(app.ui.prompt ?? '')+'</textarea></label><div class="row"><button type="submit" class="btn btn-primary" '+(!canUse||waiting?'disabled':'')+'>Ask Groq</button><span class="muted">Verify source passages before citing.</span></div></form></section>'+
    '<aside class="card stack"><h2>Try a question</h2><div class="prompt-list">'+promptExamples.map((p,i)=>'<button class="btn" type="button" data-example="'+i+'">'+esc(p)+'</button>').join('')+'</div><p class="muted">Paper references come from the catalog. Your team decides what to add to the draft.</p></aside></div>';
  app.main.querySelectorAll('[data-ai-paper]').forEach(b=>b.onclick=()=>app.openPaperSource(b.dataset.aiPaper));
  el('ai-messages').scrollTop=el('ai-messages').scrollHeight;
  app.main.querySelectorAll('[data-example]').forEach(b=>b.onclick=()=>{el('ai-input').value=promptExamples[Number(b.dataset.example)];app.ui.prompt=el('ai-input').value;el('ai-input').focus();});
  el('ai-input').oninput=e=>{app.ui.prompt=e.target.value;};
  el('ask-form').querySelector('select').onchange=e=>{app.ui.aiContext={docId:e.target.value,selection:ctx.docId===e.target.value?ctx.selection:undefined};renderAssistant();};
  el('ask-form').onsubmit=async(e)=>{
    e.preventDefault();if(waiting||!canUse)return;
    const fields=new FormData(e.target);
    const message=String(fields.get('message')).trim();if(!message)return;
    const docId=fields.get('docId')||undefined;
    const history=threads.slice(-6).map(m=>({role:m.role,content:m.text}));
    threads.push({role:'user',text:message});app.ui.prompt='';app.ui.asking=true;renderAssistant();
    try {
      const res=await request('/api/ai/ask',{message,docId,selection:docId===ctx.docId?ctx.selection:undefined,history});
      threads.push({role:'assistant',text:res.answer,sources:res.sources,proposal:res.proposal});
    }catch(err){app.toast(err.message);app.ui.prompt=message;threads.pop();}
    finally{app.ui.asking=false;if(view==='assistant')renderAssistant();}
  };
  app.main.querySelectorAll('[data-apply]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;const item=threads[Number(b.dataset.apply)];const p=item.proposal;
    const doc=app.state.docs.find(d=>d.id===p.docId);
    if(!doc||doc.version!==p.version){app.toast('The draft changed. Ask for a new suggestion with the latest text.');b.disabled=false;return;}
    try{
      const addition=p.text.split(/\n\s*\n/).filter(Boolean).map(s=>'<p>'+esc(s).replace(/\n/g,'<br>')+'</p>').join('');
      await app.saveDoc({...doc,html:safeHtml(doc.html+addition),version:p.version});
      item.applied=true;app.toast('Added to '+doc.title+'.');renderAssistant();
    }catch(err){app.toast(err.message);b.disabled=false;}
  });
  app.main.querySelectorAll('[data-note]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;const item=threads[Number(b.dataset.note)];
    try{await app.saveNote({id:crypto.randomUUID(),title:'Assistant research note',body:item.proposal?.text ?? item.text,paperId:'',version:0});item.noted=true;app.toast('Note saved.');renderAssistant();}
    catch(err){app.toast(err.message);b.disabled=false;}
  });
}
async function loadData() {
  if(app.data.papers.length){await app.refreshPdfInventory();return;}
  const response=await fetch('/api/catalog',{credentials:'same-origin'});
  if(!response.ok)throw new Error('The paper catalog could not load.');
  app.data=await response.json();
  await app.refreshPdfInventory();
}
el('menu').innerHTML=icon('menu');
el('menu').onclick=()=>setMenu(!el('sidebar').classList.contains('open'));
el('search-glyph').innerHTML=icon('search');
el('global-search').onclick=showLookup;
el('top-assistant').onclick=()=>app.go('assistant');
el('close-lookup').onclick=()=>el('lookup').close();
el('lookup-query').oninput=searchLookup;
el('close-pdf').onclick=()=>el('pdf-viewer').close();
el('pdf-viewer').addEventListener('close',()=>{const dialog=el('pdf-viewer');dialog.querySelector('iframe').removeAttribute('src');closeBrowserReader(dialog);closeLocalReader(dialog);});
el('lookup').onclick=e=>{if(e.target===el('lookup'))el('lookup').close();};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();showLookup();}});
window.addEventListener('hashchange',()=>{if(app.state)void navigate(location.hash.slice(1));});
try {
  const availability=await request('/health',undefined,'GET');
  app.ui.local=Boolean(availability.local);
  app.ui.independent=Boolean(availability.independent);
  document.body.classList.toggle('local-desk',app.ui.local);
  app.state=await request('/api/state',undefined,'GET');
  if(app.state.user.role!=='guest')await loadData();
  await navigate(location.hash.slice(1));
}catch(err) {
  app.main.innerHTML='<section class="card stack gate"><h1>Open the research desk</h1><p class="muted">'+esc(err.message)+'</p><div class="row">'+
    (err.status===401?'<a class="btn btn-primary" target="_top" href="/signin-with-chatgpt?return_to=%2F">Sign in with ChatGPT</a>':'<button type="button" class="btn" id="retry">Try again</button>')+'</div></section>';
  if(el('retry'))el('retry').onclick=()=>location.reload();
}

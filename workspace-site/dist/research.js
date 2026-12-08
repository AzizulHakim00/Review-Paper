const topics = {
  'federated-learning': 'Federated learning',
  'privacy-and-governance': 'Privacy and governance',
  'distillation-and-small-models': 'Distillation and small models',
  'hallucination-and-harm': 'Hallucination and clinical harm',
  'calibration-and-abstention': 'Calibration and abstention',
  'grounding-and-diagnosis': 'Grounding and diagnosis',
  'rare-disease-and-multilingual': 'Rare disease and multilingual'
};

const statuses = {
  pending: 'Not screened',
  advance: 'Review full text',
  exclude: 'Exclude at title/abstract',
  uncertain: 'Needs discussion'
};

const hiddenTags = /<[^>]*>/g;
const number = value => value.toLocaleString('en');
const topicLabel = value => topics[value] || value || 'Uncategorized';
const statusFor = (screens, id) => screens[id]?.status || 'pending';

function safeLink(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function bindNavigation(node, app) {
  for (const button of node.querySelectorAll('[data-research-view]')) {
    button.addEventListener('click', () => app.go(button.dataset.researchView));
  }
}

function dashboard(app) {
  const escape = app.escape;
  const papers = app.data.papers;
  const { notes, docs, screens } = app.state;
  const screened = papers.filter(paper => statusFor(screens, paper.id) !== 'pending').length;
  const advanced = papers.filter(paper => statusFor(screens, paper.id) === 'advance').length;
  const reviewedPercent = papers.length ? Math.round(screened / papers.length * 100) : 0;
  const recent = [...notes].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 4);
  const stages = [
    ['Review the protocol', 'See the scope, eligibility criteria and how to make your first contribution.', 'guide', 'Read the guide'],
    ['Screen the evidence', 'Find a paper, read the source and record your decision with a short reason.', 'papers', 'Browse papers'],
    ['Build the manuscript', 'Combine the evidence in a draft and add citations or figures as you write.', 'manuscript', 'Open manuscript']
  ];
  const metrics = [
    ['Candidate papers', papers.length, 'Across the review corpus'],
    ['Papers triaged', screened, `${number(advanced)} marked for full-text review`],
    ['Research notes', notes.length, 'Paper notes and shared ideas'],
    ['Manuscript drafts', docs.length, 'Writing and outlines']
  ];
  app.main.innerHTML = `
    <div class="research-view">
      <header class="view-header research-header">
        <div>
          <p class="eyebrow">Research workspace</p>
          <h1>Review overview</h1>
          <p class="muted">Find evidence, record decisions and turn your reading into a manuscript.</p>
        </div>
        <button class="btn btn-primary" data-research-view="manuscript">Open manuscript</button>
      </header>
      <section class="research-summary" aria-label="Review progress">
        <div class="research-summary-copy">
          <span class="research-summary-label">Title and abstract screening</span>
          <h2>${number(screened)} of ${number(papers.length)} papers triaged</h2>
          <p>Track your first-pass decisions. Formal inclusion follows full-text review.</p>
        </div>
        <div class="research-summary-progress">
          <div><strong>${reviewedPercent}%</strong><span>triaged</span></div>
          <progress max="100" value="${reviewedPercent}" aria-label="Review progress"></progress>
        </div>
      </section>
      <section class="research-metrics" aria-label="Workspace counts">
        ${metrics.map(([label, value, caption]) => `
          <article class="card research-metric">
            <span>${label}</span><strong>${number(value)}</strong><small>${caption}</small>
          </article>`).join('')}
      </section>
      <div class="research-dashboard-cols">
        <section class="card research-section">
          <h2>Review workflow</h2>
          <ol class="research-stages">
            ${stages.map(([title, explanation, target, action], index) => `
              <li>
                <span class="research-stage-index" aria-hidden="true">${index + 1}</span>
                <div><h3>${title}</h3><p>${explanation}</p></div>
                <button class="btn" data-research-view="${target}">${action}</button>
              </li>`).join('')}
          </ol>
        </section>
        <section class="card research-section">
          <div class="research-section-heading">
            <h2>Recent notes</h2>
            <button class="btn" data-research-view="notes">All notes</button>
          </div>
          ${recent.length ? `
            <ul class="research-recent">
              ${recent.map(note => `
                <li>
                  <strong>${escape(note.title || 'Untitled note')}</strong>
                  <p>${escape((note.body || '').replace(hiddenTags, ' ').trim().slice(0, 130) || 'No note text yet.')}</p>
                  <span>${escape(note.paperId || 'General note')} · ${escape(app.formatDate(note.updatedAt))}</span>
                </li>`).join('')}
            </ul>` : `
            <div class="research-empty research-empty-inline">
              <strong>Your first note starts here</strong>
              <p>Capture a finding, a question or a citation when you open a paper.</p>
              <button class="btn" data-research-view="papers">Find a paper</button>
            </div>`}
        </section>
      </div>
    </div>`;
  bindNavigation(app.main, app);
}

function findPapers(papers, screens, filter) {
  const query = filter.query.toLowerCase().trim();
  return papers.filter(paper => {
    if (filter.topic && paper.topic !== filter.topic) return false;
    if (filter.status && statusFor(screens, paper.id) !== filter.status) return false;
    const terms = [paper.title, paper.id, paper.authors, topicLabel(paper.topic), paper.year, paper.doi];
    return !query || terms.join(' ').toLowerCase().includes(query);
  });
}

function detail(app, paper) {
  if (!paper) return `
    <div class="research-empty">
      <strong>Open a paper</strong>
      <p>Select a title to see the publication and record your review.</p>
    </div>`;
  const escape = app.escape;
  const source = safeLink(paper.publication_url || paper.index_url);
  const fullText = safeLink(paper.full_text_route);
  const hasPdf = app.ui.pdfIds?.has(paper.id);
  const screen = app.state.screens[paper.id];
  const status = screen?.status || 'pending';
  const notes = app.state.notes.filter(note => note.paperId === paper.id);
  const readonly = ['viewer', 'reader'].includes(app.state.user?.role);
  return `
    <div class="research-detail-content">
      <div class="research-detail-code">
        <span class="research-paper-id">${escape(paper.id)}</span>
        <button class="research-dismiss btn" type="button" data-dismiss-detail aria-label="Close paper preview">×</button>
      </div>
      <h2>${escape(paper.title)}</h2>
      <p class="research-detail-topic">${escape(topicLabel(paper.topic))}${paper.year ? ` · ${escape(paper.year)}` : ''}</p>
      ${paper.authors ? `<p class="muted">${escape(paper.authors)}</p>` : ''}
      ${paper.venue ? `<p class="muted">${escape(paper.venue)}</p>` : ''}
      <div class="research-source-actions">
        ${hasPdf ? '<button class="btn btn-primary" type="button" data-read-pdf>Read in workspace</button>' :
          app.ui.pdfInventoryError ? '<p class="muted">PDF storage unavailable. Refresh the PDF library to check again.</p>' :
          app.state.user.role==='owner' ? '<button class="btn btn-primary" type="button" data-pick-pdf>Upload PDF</button><input type="file" data-pdf-file accept="application/pdf,.pdf" hidden>' : '<p class="muted">PDF not stored yet. Ask the owner to import an authorized copy.</p>'}
      </div>
      ${!hasPdf&&!app.ui.pdfInventoryError&&app.state.user.role==='owner'?'<p class="muted">Add an authorized PDF to enable reading without leaving the desk.</p>':''}
      ${paper.doi? `<p class="muted">DOI: ${escape(paper.doi)}</p>`:''}
      ${source||fullText?`<details class="research-detail-rule"><summary>External publication links (optional)</summary><div class="research-source-actions">
        ${source ? `<a class="btn" href="${escape(source)}" target="_blank" rel="noopener noreferrer">Publisher / index</a>` : ''}
        ${fullText && fullText !== source ? `<a class="btn" href="${escape(fullText)}" target="_blank" rel="noopener noreferrer">External full text</a>` : ''}
      </div></details>`:''}
      <div class="research-detail-rule">
        <h3>Screening decision</h3>
        <p class="muted">${escape(paper.tracker_scope || 'Use the protocol to assess eligibility.')}</p>
        ${readonly ? `<span class="research-status" data-screen-status="${escape(status)}">${escape(statuses[status] || status)}</span><p>${escape(screen?.reason || '')}</p>` : `
          <form data-screen-form>
            <label class="research-field">
              Decision
              <select name="status">
                ${Object.entries(statuses).map(([value, label]) => `<option value="${value}" ${status === value ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </label>
            <label class="research-field">
              Reason or follow-up
              <textarea name="reason" rows="3" maxlength="2000" placeholder="Record what supports your decision.">${escape(screen?.reason || '')}</textarea>
            </label>
            <button type="submit" class="btn btn-primary">Save decision</button>
          </form>`}
      </div>
      <div class="research-detail-rule">
        <div class="research-section-heading"><h3>Linked notes</h3>${readonly ? '' : '<button class="btn" data-paper-note>Add note</button>'}</div>
        ${notes.length ? `<ul class="research-linked-notes">${notes.map(note => `<li><strong>${escape(note.title || 'Untitled note')}</strong><p>${escape((note.body || '').replace(hiddenTags, ' ').trim().slice(0, 130))}</p></li>`).join('')}</ul>` :
          '<p class="muted">Capture methods, outcomes or questions as you read.</p>'}
      </div>
    </div>`;
}

function papersView(app) {
  const escape = app.escape;
  const filter = app.ui.researchPapers ||= { query: '', topic: '', status: '', page: 0, selected: '' };
  const pageSize = 16;
  const papers = app.data.papers;
  if (app.ui.paperId && papers.some(paper => paper.id === app.ui.paperId)) {
    Object.assign(filter, { query: app.ui.paperId, topic: '', status: '', page: 0, selected: app.ui.paperId });
    delete app.ui.paperId;
  }
  const choices = [...new Set(papers.map(paper => paper.topic).filter(Boolean))].sort((a, b) => topicLabel(a).localeCompare(topicLabel(b)));
  app.main.innerHTML = `
    <div class="research-view">
      <header class="view-header research-header">
        <div>
          <p class="eyebrow">Evidence library</p>
          <h1>Papers</h1>
          <p class="muted">Browse ${number(papers.length)} candidates, read stored PDFs and track eligibility. ${app.ui.pdfInventoryError?'PDF availability could not be checked.':number(papers.filter(p=>app.ui.pdfIds?.has(p.id)).length)+' stored PDFs.'}</p>
        </div>
        <button class="btn" data-research-view="guide">Screening guide</button>
      </header>
      <div class="research-paper-layout">
        <section class="card research-paper-list">
          <div class="research-filters">
            <label class="research-field">
              Find a paper
              <input type="search" placeholder="Search title, author, ID or DOI" data-paper-search value="${escape(filter.query)}">
            </label>
            <label class="research-field">
              Topic
              <select data-paper-topic>
                <option value="">All topics</option>
                ${choices.map(value => `<option value="${escape(value)}" ${filter.topic === value ? 'selected' : ''}>${escape(topicLabel(value))}</option>`).join('')}
              </select>
            </label>
            <label class="research-field">
              Screening
              <select data-paper-status>
                <option value="">All decisions</option>
                ${Object.entries(statuses).map(([value, label]) => `<option value="${value}" ${filter.status === value ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </label>
          </div>
          <div data-paper-results></div>
        </section>
        <aside class="card research-paper-detail" aria-label="Selected paper" data-paper-detail></aside>
      </div>
    </div>`;
  bindNavigation(app.main, app);
  const results = app.main.querySelector('[data-paper-results]');
  const panel = app.main.querySelector('[data-paper-detail]');

  function renderResults() {
    const matched = findPapers(papers, app.state.screens, filter);
    const pages = Math.max(1, Math.ceil(matched.length / pageSize));
    filter.page = Math.min(filter.page, pages - 1);
    const start = filter.page * pageSize;
    const current = matched.slice(start, start + pageSize);
    results.innerHTML = `
      <div class="research-results-label" role="status">
        ${matched.length ? `Showing ${number(start + 1)}–${number(start + current.length)} of ${number(matched.length)} papers` : 'No matching papers'}
      </div>
      ${current.length ? `<ul class="research-paper-items">
        ${current.map(paper => {
          const status = statusFor(app.state.screens, paper.id);
          return `<li><button type="button" class="research-paper-row" data-paper-id="${escape(paper.id)}" aria-pressed="${filter.selected === paper.id}">
            <span><span class="research-paper-id">${escape(paper.id)}</span><strong>${escape(paper.title)}</strong>
              <small>${escape(topicLabel(paper.topic))}${paper.year ? ` · ${escape(paper.year)}` : ''} · ${app.ui.pdfInventoryError?'PDF status unknown':app.ui.pdfIds?.has(paper.id)?'PDF ready':'PDF not stored'}</small></span>
            <span class="research-status" data-screen-status="${escape(status)}">${escape(statuses[status] || status)}</span>
          </button></li>`;
        }).join('')}
      </ul>` : `<div class="research-empty"><strong>No results</strong><p>Try a shorter search or clear the filters.</p><button class="btn" type="button" data-paper-clear>Clear filters</button></div>`}
      ${pages > 1 ? `<div class="research-pagination" aria-label="Papers pagination">
        <button class="btn" type="button" data-paper-prev ${filter.page === 0 ? 'disabled' : ''}>Previous</button>
        <span>Page ${number(filter.page + 1)} of ${number(pages)}</span>
        <button class="btn" type="button" data-paper-next ${filter.page + 1 === pages ? 'disabled' : ''}>Next</button>
      </div>` : ''}`;
  }

  function renderDetail() {
    const paper = papers.find(item => item.id === filter.selected);
    panel.innerHTML = detail(app, paper);
    panel.classList.toggle('research-detail-selected', Boolean(paper));
    panel.querySelector('[data-dismiss-detail]')?.addEventListener('click', () => {
      const previous = filter.selected;
      filter.selected = '';
      renderDetail();
      renderResults();
      const button = [...results.querySelectorAll('[data-paper-id]')].find(item => item.dataset.paperId === previous);
      (button || app.main.querySelector('[data-paper-search]'))?.focus({ preventScroll: true });
    });
    panel.querySelector('[data-read-pdf]')?.addEventListener('click', ()=>app.openPdf(paper.id,paper.title));
    const picker=panel.querySelector('[data-pdf-file]');
    const pickerButton=panel.querySelector('[data-pick-pdf]');
    if(picker && pickerButton){
      pickerButton.onclick=()=>picker.click();
      picker.onchange=async()=>{
        const file=picker.files[0];
        if(!file)return;
        if(file.size>25*1024*1024){app.toast('Upload a PDF of 25 MB or less.');return;}
        pickerButton.disabled=true;
        try { await app.uploadPdf(paper.id,file); renderDetail();renderResults();app.toast('PDF saved in the private workspace.'); }
        catch(error){app.toast(error.message);pickerButton.disabled=false;picker.value='';}
      };
    }
    panel.querySelector('[data-paper-note]')?.addEventListener('click', () => app.openNote(paper.id));
    panel.querySelector('[data-screen-form]')?.addEventListener('submit', async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const status = data.get('status');
      const reason = data.get('reason').trim();
      if (['exclude', 'uncertain'].includes(status) && !reason) {
        app.toast('Add a reason for this screening decision.');
        return;
      }
      const submit = event.submitter;
      if (submit) submit.disabled = true;
      try {
        await app.reviewPaper(paper.id, status, reason);
        renderDetail();
        renderResults();
        panel.querySelector('[data-screen-form] button[type=submit]')?.focus({ preventScroll: true });
      } catch (error) {
        app.toast(error.message || 'Could not save the decision.');
      } finally {
        if (submit) submit.disabled = false;
      }
    });
  }

  app.main.querySelector('[data-paper-search]').addEventListener('input', event => {
    filter.query = event.target.value;
    filter.page = 0;
    renderResults();
  });
  for (const field of ['topic', 'status']) {
    app.main.querySelector(`[data-paper-${field}]`).addEventListener('change', event => {
      filter[field] = event.target.value;
      filter.page = 0;
      renderResults();
    });
  }
  results.addEventListener('click', event => {
    const paper = event.target.closest('[data-paper-id]');
    if (paper) {
      filter.selected = paper.dataset.paperId;
      renderResults();
      renderDetail();
      panel.querySelector('[data-dismiss-detail]')?.focus({ preventScroll: true });
      if (matchMedia('(max-width: 850px)').matches) panel.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    const pagination = event.target.closest('[data-paper-prev], [data-paper-next]');
    if (pagination) {
      const forward = pagination.hasAttribute('data-paper-next');
      filter.page += forward ? 1 : -1;
      renderResults();
      const preferred = forward ? '[data-paper-next]:not(:disabled)' : '[data-paper-prev]:not(:disabled)';
      (results.querySelector(preferred) || results.querySelector('.research-pagination button:not(:disabled)'))?.focus({ preventScroll: true });
      results.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    if (event.target.closest('[data-paper-clear]')) {
      Object.assign(filter, { query: '', topic: '', status: '', page: 0 });
      papersView(app);
      app.main.querySelector('[data-paper-search]')?.focus();
    }
  });
  renderResults();
  renderDetail();
}

const steps = [
  { label: 'Get oriented', title: 'Learn the scope', detail: 'FedTRACE-Dx maps how clinical language models handle privacy, harmful errors and diagnostic usefulness. Open the full protocol and confirm the eligibility rules with the team before making decisions.', link: 'protocol/review-protocol.md', linkLabel: 'Read the review protocol' },
  { label: 'Screen a paper', title: 'Check whether the evidence fits', detail: 'Start with a paper from the evidence library. Open the source, match the title or DOI, and compare the setting, model, task and publication type with the inclusion rules. Use Needs discussion when it is ambiguous.', view: 'papers', linkLabel: 'Find a paper to screen' },
  { label: 'Extract evidence', title: 'Leave a note the team can verify', detail: 'Record the population and model, what was tested, the reported result, and a page or table number. Add any caveat, then record a decision and a reason. For related reports, check whether they describe the same study.', view: 'notes', linkLabel: 'Open research notes' },
  { label: 'Write and cite', title: 'Draft a small section', detail: 'Summarize the evidence in your own words and cite the original papers. Upload or paste figures where they support the argument. Open the outline for the section order and expected tables.', view: 'manuscript', linkLabel: 'Open manuscript editor' }
];

function guide(app) {
  const escaped = app.escape;
  const repo = 'https://github.com/AzizulHakim00/Review-Paper/blob/main/';
  const headings = String(app.data.outline || '').split('\n')
    .map(line => line.match(/^##\s+(?!#)(.+)$/)?.[1])
    .filter(Boolean);
  app.main.innerHTML = `
    <div class="research-view">
      <header class="view-header research-header">
        <div>
          <p class="eyebrow">Contributor guide</p>
          <h1>Getting started</h1>
          <p class="muted">Contribute a screening decision, a useful note or a draft section.</p>
        </div>
      </header>
      <div class="research-guide-layout">
        <section class="card research-section">
          <h2>Your first contribution</h2>
          <ol class="research-guide-steps">
            ${steps.map((step, i) => `<li>
              <span class="research-stage-index" aria-hidden="true">${i + 1}</span>
              <div><p class="research-guide-label">${step.label}</p><h3>${step.title}</h3><p>${step.detail}</p>
                ${step.view ? `<button class="btn" data-research-view="${step.view}">${step.linkLabel}</button>` :
                  `<a class="btn" href="${repo}${step.link}" target="_blank" rel="noopener noreferrer">${step.linkLabel}</a>`}
              </div>
            </li>`).join('')}
          </ol>
        </section>
        <div class="research-guide-aside">
          <section class="card research-section">
            <h2>What to record</h2>
            <dl class="research-guide-checklist">
              <div><dt>Clinical context</dt><dd>Population, task, dataset, setting and comparison.</dd></div>
              <div><dt>Methods</dt><dd>Model, training approach, privacy or safety mechanism.</dd></div>
              <div><dt>Outcomes</dt><dd>Metric, reported value, denominator and test conditions.</dd></div>
              <div><dt>Source</dt><dd>DOI or record ID, page or table, and any uncertainty.</dd></div>
            </dl>
          </section>
          <section class="card research-section">
            <h2>Manuscript outline</h2>
            ${headings.length ? `<ul class="research-outline-headings">${headings.slice(0, 10).map(heading => `<li>${escaped(heading)}</li>`).join('')}</ul>` : '<p class="muted">Find the section order and table plan in the source outline.</p>'}
            <a class="btn" href="${repo}review/outline.md" target="_blank" rel="noopener noreferrer">Read the full outline</a>
          </section>
        </div>
      </div>
    </div>`;
  bindNavigation(app.main, app);
}

export function renderResearch(view, app) {
  if (view === 'papers') papersView(app);
  else if (view === 'guide' || view === 'getting-started') guide(app);
  else dashboard(app);
}

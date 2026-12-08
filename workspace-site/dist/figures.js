import {FigureHistory} from './figure-history.js';
const scenes = new WeakMap();
const board = { width: 1040, height: 680 };
const box = { width: 244, height: 76 };
const maxNodes = 24;
const maxEdges = 48;
const styles = {
  blue: { name: 'Blue', fill: '#eef1fc', border: '#4a55a0' },
  green: { name: 'Sage', fill: '#eaf5ed', border: '#3f7555' },
  gold: { name: 'Sand', fill: '#fff6e7', border: '#936b33' },
  gray: { name: 'Gray', fill: '#f1f3f6', border: '#526078' },
};

const key = () => crypto.randomUUID();
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const clip = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const coord = (value, limit, fallback = 20) => Number.isFinite(Number(value))
  ? clip(Math.round(Number(value)), 8, limit - 8)
  : fallback;

function node(label, x, y, tone = 'blue') {
  return { id: key(), label, x, y, tone };
}

function draft(template) {
  const assembly = (title, nodes, pairs) => ({
    id: key(), kind: 'figure', title, version: 0,
    body: { nodes, edges: pairs.map(([from, to]) => ({ from: nodes[from].id, to: nodes[to].id })) },
  });
  if (template === 'selection') return assembly('Study selection', [
    node('Database records identified\nn = ____', 220, 38),
    node('Other records identified\nn = ____', 524, 38, 'gray'),
    node('Remove duplicates\nn = ____ before removal', 220, 144),
    node('Duplicates removed\nn = ____', 524, 144, 'gray'),
    node('Title and abstract screened\nn = ____', 220, 250),
    node('Records excluded\nn = ____', 524, 250, 'gray'),
    node('Reports sought for retrieval\nn = ____', 220, 356),
    node('Reports not retrieved\nn = ____', 524, 356, 'gray'),
    node('Reports assessed for eligibility\nn = ____', 220, 462),
    node('Reports excluded with reasons\nn = ____', 524, 462, 'gray'),
    node('Studies included in synthesis\nn = ____', 220, 568, 'green'),
  ], [[0, 2], [1, 2], [2, 3], [2, 4], [4, 5], [4, 6], [6, 7], [6, 8], [8, 9], [8, 10]]);
  if (template === 'evidence') return assembly('Evidence flow', [
    node('Register questions and eligibility', 140, 100),
    node('Run and record database searches', 480, 100),
    node('Screen and resolve disagreements', 480, 252, 'gray'),
    node('Extract findings with page locators', 140, 252, 'gray'),
    node('Appraise study limitations', 140, 404, 'gold'),
    node('Synthesize evidence by question', 480, 404, 'green'),
  ], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
  return assembly('Untitled figure', [node('New box', 398, 272)], []);
}

export function normalizeFigure(record) {
  const accepted = new Set();
  const nodes = (Array.isArray(record.body?.nodes) ? record.body.nodes : [])
    .slice(0, maxNodes)
    .flatMap(value => {
      if (!value || typeof value.id !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(value.id) || accepted.has(value.id)) return [];
      accepted.add(value.id);
      return [{
        id: value.id,
        label: String(value.label ?? '').slice(0, 160),
        x: coord(value.x, board.width - box.width),
        y: coord(value.y, board.height - box.height),
        tone: Object.hasOwn(styles, value.tone) ? value.tone : 'blue',
      }];
    });
  const joined = new Set();
  const edges = (Array.isArray(record.body?.edges) ? record.body.edges : [])
    .slice(0, maxEdges)
    .filter(value => {
      if (!value || !accepted.has(value.from) || !accepted.has(value.to) || value.from === value.to) return false;
      const direction = value.from + '>' + value.to;
      if (joined.has(direction)) return false;
      joined.add(direction);
      return true;
    })
    .map(({ from, to }) => ({ from, to }));
  return {
    id: String(record.id),
    kind: 'figure',
    title: String(record.title ?? '').slice(0, 120),
    version: Number(record.version) || 0,
    updatedAt: record.updatedAt,
    body: { nodes, edges },
  };
}

function lines(text) {
  const maxChars = 30;
  const rows = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    const pieces = paragraph.trim().split(/\s+/u);
    for (const piece of pieces) {
      if (line && line.length + 1 + piece.length > maxChars) {
        rows.push(line);
        line = '';
      }
      if (piece.length > maxChars) {
        const chars = Array.from(piece);
        while (chars.length > maxChars) rows.push(chars.splice(0, maxChars).join(''));
        line = chars.join('');
      } else if (piece) {
        line = line ? line + ' ' + piece : piece;
      }
    }
    rows.push(line);
  }
  if (rows.length > 4) rows[3] = rows[3].slice(0, maxChars - 1) + '…';
  return rows.slice(0, 4);
}

function connector(from, to) {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const horizontal = Math.abs(x) / box.width > Math.abs(y) / box.height;
  if (horizontal) {
    const start = from.x + (x > 0 ? box.width : 0);
    const end = to.x + (x > 0 ? -3 : box.width + 3);
    const mid = (start + end) / 2;
    return `M ${start} ${from.y + box.height / 2} H ${mid} V ${to.y + box.height / 2} H ${end}`;
  }
  const start = from.y + (y >= 0 ? box.height : 0);
  const end = to.y + (y >= 0 ? -3 : box.height + 3);
  const mid = (start + end) / 2;
  return `M ${from.x + box.width / 2} ${start} V ${mid} H ${to.x + box.width / 2} V ${end}`;
}

export function figureSVG(figure, { selected = '', preview = false, interactive = false } = {}) {
  const { nodes, edges } = figure.body;
  const frame = !preview && nodes.length ? {
    x: Math.min(...nodes.map(value => value.x)) - 28,
    y: Math.min(...nodes.map(value => value.y)) - 28,
    width: Math.max(...nodes.map(value => value.x)) - Math.min(...nodes.map(value => value.x)) + box.width + 56,
    height: Math.max(...nodes.map(value => value.y)) - Math.min(...nodes.map(value => value.y)) + box.height + 56,
  } : { x: 0, y: 0, ...board };
  const nodesById = new Map(nodes.map(value => [value.id, value]));
  const connectors = edges.map(edge => {
    const from = nodesById.get(edge.from);
    const to = nodesById.get(edge.to);
    return from && to ? `<path d="${connector(from, to)}" stroke="#4b556b" stroke-width="2" fill="none" marker-end="url(#figure-arrow)"/>` : '';
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="${frame.x} ${frame.y} ${frame.width} ${frame.height}" role="${interactive ? 'group' : 'img'}" aria-label="${escape(figure.title || 'Figure canvas')}">
    <title>${escape(figure.title || 'Untitled figure')}</title>
    <defs><marker id="figure-arrow" markerWidth="7" markerHeight="7" refX="6.7" refY="3.5" orient="auto"><path d="M0 0 7 3.5 0 7z" fill="#4b556b"/></marker>
    ${preview ? '<pattern id="figure-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.85" fill="#c8d0df"/></pattern>' : ''}</defs>
    <rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" fill="white"/>
    ${preview ? '<rect width="100%" height="100%" fill="url(#figure-grid)"/>' : ''}
    ${connectors}
    ${nodes.map(value => {
      const palette = styles[value.tone] || styles.blue;
      const pieces = lines(value.label);
      const active = preview && selected === value.id;
      return `<g transform="translate(${value.x},${value.y})" ${interactive ? 'data-figure-node="' + escape(value.id) + '" role="button" tabindex="0" aria-label="' + escape(value.label || 'Empty box') + '" aria-pressed="' + active + '"' : ''}>
        <rect width="${box.width}" height="${box.height}" rx="7" fill="${palette.fill}" stroke="${palette.border}" stroke-width="${active ? 3 : 1.6}"/>
        <text x="${box.width / 2}" y="${box.height / 2 - (pieces.length - 1) * 8.5}" fill="#17263b" font-size="14" font-weight="600" dominant-baseline="central" text-anchor="middle" font-family="Arial, Helvetica, sans-serif">${pieces.map((line, index) => `<tspan x="${box.width / 2}" dy="${index ? 17 : 0}">${escape(line)}</tspan>`).join('')}</text>
      </g>`;
    }).join('')}
  </svg>`;
}

function getScene(app) {
  let scene = scenes.get(app);
  if (scene) return scene;
  scene = { records: [], current: null, selected: '', dirty: false, busy: false };
  scenes.set(app, scene);
  window.addEventListener('beforeunload', event => {
    if (!scene.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  return scene;
}

function writable(app) {
  return ['owner', 'editor'].includes(app.state?.user?.role);
}

function filename(title) {
  return (title.trim().normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || 'research-figure').toLowerCase();
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function png(figure) {
  const svg = new Blob([figureSVG(figure)], { type: 'image/svg+xml;charset=utf-8' });
  const src = URL.createObjectURL(svg);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const scale = 2.5;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(image.naturalWidth * scale);
    canvas.height = Math.ceil(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image export is unavailable in this browser.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('The figure could not be converted to PNG.');
    return blob;
  } finally {
    URL.revokeObjectURL(src);
  }
}

function markup(scene, app) {
  const figures = scene.records.map(record => `<option value="${escape(record.id)}" ${record.id === scene.current?.id ? 'selected' : ''}>${escape(record.title || 'Untitled figure')}</option>`).join('');
  const actions = `<div class="figure-toolbar">
    <label>Saved figures<select data-figure-load><option value="">Select a figure</option>${figures}</select></label>
    ${writable(app) ? `<label>New from template<select data-figure-template><option value="selection">Study selection</option><option value="evidence">Evidence workflow</option><option value="blank">Blank figure</option></select></label><button type="button" class="btn" data-figure-new>New figure</button>` : ''}
  </div>`;
  const header = `<header class="view-header"><div><p class="eyebrow">Writing workshop</p><h1>Figure studio</h1><p class="muted">Build a study-selection flowchart or draw how evidence moves through your review.</p></div></header>`;
  if (!scene.current) return `<div class="figure-workshop">${header}${actions}<section class="card figure-empty">No saved figure is selected.</section></div>`;
  const figure = scene.current;
  const canWrite = writable(app);
  const selected = figure.body.nodes.find(value => value.id === scene.selected);
  const options = figure.body.nodes.map(value => `<option value="${escape(value.id)}">${escape(value.label.split('\n')[0] || 'Empty box')}</option>`).join('');
  const nodes = new Map(figure.body.nodes.map(value => [value.id, value]));
  const edges = figure.body.edges.map((value, index) => `<li><span>${escape(nodes.get(value.from)?.label.split('\n')[0])} → ${escape(nodes.get(value.to)?.label.split('\n')[0])}</span><button type="button" class="btn" data-figure-remove-edge="${index}" aria-label="Remove connector ${index + 1}">Remove</button></li>`).join('');
  const sections = app.state.docs.map(value => `<option value="${escape(value.id)}">${escape(value.title)}</option>`).join('');
  return `<div class="figure-workshop">
    ${header}
    ${actions}
    <div class="figure-titlebar">
      <label>Figure title<input data-figure-title maxlength="120" value="${escape(figure.title)}" ${canWrite ? '' : 'readonly'}></label>
      <div class="figure-buttons">
        ${canWrite ? '<button type="button" class="btn btn-primary" data-figure-save>Save figure</button><button type="button" class="btn" data-figure-undo>Undo</button><button type="button" class="btn" data-figure-redo>Redo</button>' : ''}
        <button type="button" class="btn" data-figure-svg>SVG</button>
        <button type="button" class="btn" data-figure-png>PNG</button>
      </div>
      <span class="muted" data-figure-status role="status">${scene.dirty ? 'Unsaved changes' : figure.version ? 'Saved' : 'New draft'}</span>
    </div>
    <div class="figure-editor-grid">
      <section class="card figure-canvas-card">
        <div class="figure-canvas-heading"><h2>Canvas</h2>${canWrite ? '<button type="button" class="btn" data-figure-add>Add box</button>' : ''}</div>
        <div class="figure-canvas" data-figure-board>${figureSVG(figure, { preview: true, selected: scene.selected, interactive: canWrite })}</div>
        ${canWrite ? '<p class="muted">Drag a box to move it, or select it and use the arrow keys. Hold Shift to move farther.</p>' : ''}
      </section>
      ${canWrite ? `<div class="figure-inspector">
        <section class="card figure-controls">
          <h2>Box</h2>
          ${selected ? `<label>Label<textarea data-figure-label maxlength="160" rows="3">${escape(selected.label)}</textarea></label>
            <label>Color<select data-figure-tone>${Object.entries(styles).map(([key, value]) => `<option value="${key}" ${key === selected.tone ? 'selected' : ''}>${value.name}</option>`).join('')}</select></label>
            <div class="figure-buttons"><button type="button" class="btn" data-figure-duplicate>Duplicate box</button><button type="button" class="btn" data-figure-remove>Remove box</button></div>` : '<p class="muted">Select a box on the canvas to edit it.</p>'}
        </section>
        <section class="card figure-controls">
          <h2>Connectors</h2>
          <form data-figure-connect>
            <div class="figure-connect-fields"><label>From<select name="from" required><option value="">Select box</option>${options}</select></label>
            <label>To<select name="to" required><option value="">Select box</option>${options}</select></label></div>
            <button type="submit" class="btn">Connect</button>
          </form>
          ${edges ? `<ul class="figure-edges">${edges}</ul>` : ''}
        </section>
        <section class="card figure-controls">
          <h2>Manuscript</h2>
          ${sections ? `<form data-figure-insert><label>Section<select name="section" required>${sections}</select></label>
          <button type="submit" class="btn btn-primary">Insert figure</button></form>` : '<p class="muted">Create a manuscript section before inserting a figure.</p>'}
        </section>
      </div>` : ''}
    </div>
  </div>`;
}

function historyControls(scene,root){
  const undo=root.querySelector('[data-figure-undo]'),redo=root.querySelector('[data-figure-redo]');
  if(undo)undo.disabled=!scene.history?.past.length;
  if(redo)redo.disabled=!scene.history?.future.length;
}
function noteChange(scene, root) {
  scene.history?.record(scene.current);
  historyControls(scene,root);
  scene.dirty = true;
  scene.edits = (scene.edits || 0) + 1;
  root.querySelector('[data-figure-status]').textContent = 'Unsaved changes';
}

async function save(app, scene, root) {
  if (scene.saving) return scene.saving;
  if (!scene.current || (!scene.dirty && scene.current.version > 0)) return true;
  if (!scene.current.title.trim()) throw new Error('Enter a title before saving.');
  const current = scene.current;
  const revision = scene.edits;
  const payload = normalizeFigure(current);
  const status = root?.querySelector('[data-figure-status]');
  const button = root?.querySelector('[data-figure-save]');
  if (status) status.textContent = 'Saving…';
  if (button) button.disabled = true;
  scene.saving = (async () => {
    try {
      const response = await app.request('/api/workshop', payload);
      const stored = normalizeFigure(response.record || response);
      if (stored.id !== payload.id || stored.version <= payload.version) throw new Error('The figure was not saved.');
      scene.records = [stored, ...scene.records.filter(record => record.id !== stored.id)];
      if (scene.current === current) {
        current.version = stored.version;
        current.updatedAt = stored.updatedAt;
        if (scene.edits === revision) scene.dirty = false;
        if (status) status.textContent = scene.dirty ? 'Unsaved changes' : 'Saved';
        const list = root?.querySelector('[data-figure-load]');
        if (list?.isConnected) {
          let option = Array.from(list.options).find(entry => entry.value === stored.id);
          if (!option) {
            option = document.createElement('option');
            option.value = stored.id;
            list.append(option);
          }
          option.textContent = stored.title;
          list.value = stored.id;
        }
      }
      return true;
    } catch (error) {
      if (status) status.textContent = error.message;
      throw error;
    } finally {
      if (button) button.disabled = false;
    }
  })().finally(() => { scene.saving = null; });
  return scene.saving;
}

export async function flushFigures(app) {
  const scene = getScene(app);
  if (!writable(app) || !scene.current) return true;
  while (scene.saving || scene.dirty) await save(app, scene, app.main);
  return true;
}

function render(app) {
  const scene = getScene(app);
  const root = app.main;
  if(scene.current && scene.history?.id!==scene.current.id)scene.history=new FigureHistory(scene.current);
  root.innerHTML = markup(scene, app);
  historyControls(scene,root);
  const boardNode = root.querySelector('[data-figure-board]');
  const redraw = (focus = '') => {
    if (!boardNode) return;
    boardNode.innerHTML = figureSVG(scene.current, {
      selected: scene.selected, preview: true, interactive: writable(app),
    });
    if (focus) boardNode.querySelector('[data-figure-node="' + focus + '"]')?.focus();
  };
  const use = async figure => {
    if (scene.busy) return;
    scene.busy = true;
    try {
      await flushFigures(app);
      scene.current = figure;
      scene.history=new FigureHistory(figure);
      scene.selected = figure.body.nodes[0]?.id || '';
      render(app);
    } catch (error) {
      app.toast(error.message);
      root.querySelector('[data-figure-load]').value = scene.current?.version ? scene.current.id : '';
    } finally {
      scene.busy = false;
    }
  };
  root.querySelector('[data-figure-new]')?.addEventListener('click', () => {
    void use(draft(root.querySelector('[data-figure-template]').value));
  });
  root.querySelector('[data-figure-load]')?.addEventListener('change', event => {
    const stored = scene.records.find(record => record.id === event.target.value);
    if (stored && stored.id !== scene.current?.id) void use(normalizeFigure(stored));
    else event.target.value = scene.current?.version ? scene.current.id : '';
  });
  root.querySelector('[data-figure-svg]')?.addEventListener('click', () => {
    const svg = new Blob([figureSVG(scene.current)], { type: 'image/svg+xml;charset=utf-8' });
    download(svg, filename(scene.current.title) + '.svg');
  });
  root.querySelector('[data-figure-png]')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const name = filename(scene.current.title) + '.png';
      download(await png(scene.current), name);
    } catch (error) { app.toast(error.message); }
    finally { button.disabled = false; }
  });
  if (!writable(app) || !scene.current) return;
  const figure = scene.current;
  const liveNode = () => figure.body.nodes.find(value => value.id === scene.selected);
  const moveHistory=direction=>{
    const next=scene.history[direction]();
    if(!next)return;
    figure.title=next.title;figure.body=next.body;
    if(!liveNode())scene.selected=figure.body.nodes[0]?.id||'';
    scene.dirty=true;scene.edits=(scene.edits||0)+1;
    render(app);
  };
  root.querySelector('[data-figure-undo]').onclick=()=>moveHistory('undo');
  root.querySelector('[data-figure-redo]').onclick=()=>moveHistory('redo');
  root.querySelector('[data-figure-duplicate]')?.addEventListener('click',()=>{
    const current=liveNode();
    if(!current||figure.body.nodes.length>=maxNodes){app.toast('No more boxes can be added.');return;}
    const added=node(current.label,coord(current.x+28,board.width-box.width),coord(current.y+28,board.height-box.height),current.tone);
    figure.body.nodes.push(added);scene.selected=added.id;noteChange(scene,root);render(app);
  });
  const add = () => {
    if (figure.body.nodes.length >= maxNodes) { app.toast('This figure can hold up to 24 boxes.'); return; }
    const x = 50 + (figure.body.nodes.length % 3) * 320;
    const y = 42 + (figure.body.nodes.length % 5) * 116;
    const added = node('New box', x, y);
    figure.body.nodes.push(added);
    scene.selected = added.id;
    noteChange(scene, root);
    render(app);
    root.querySelector('[data-figure-label]').select();
  };
  root.querySelector('[data-figure-add]').onclick = add;
  root.querySelector('[data-figure-title]').oninput = event => {
    figure.title = event.target.value;
    noteChange(scene, root);
  };
  root.querySelector('[data-figure-label]')?.addEventListener('input', event => {
    const current = liveNode();
    current.label = event.target.value;
    for (const option of root.querySelectorAll('[data-figure-connect] option[value="' + current.id + '"]')) {
      option.textContent = current.label.split('\n')[0] || 'Empty box';
    }
    noteChange(scene, root);
    redraw();
  });
  root.querySelector('[data-figure-tone]')?.addEventListener('change', event => {
    liveNode().tone = event.target.value;
    noteChange(scene, root);
    redraw();
  });
  root.querySelector('[data-figure-remove]')?.addEventListener('click', () => {
    if (!liveNode()) return;
    figure.body.nodes = figure.body.nodes.filter(value => value.id !== scene.selected);
    figure.body.edges = figure.body.edges.filter(value => value.from !== scene.selected && value.to !== scene.selected);
    scene.selected = figure.body.nodes[0]?.id || '';
    noteChange(scene, root);
    render(app);
    root.querySelector('[data-figure-add]').focus();
  });
  root.querySelector('[data-figure-connect]').onsubmit = event => {
    event.preventDefault();
    const { from, to } = Object.fromEntries(new FormData(event.currentTarget));
    if (from === to) { app.toast('Choose two different boxes.'); return; }
    if (figure.body.edges.length >= maxEdges) { app.toast('This figure can hold up to 48 connectors.'); return; }
    if (figure.body.edges.some(value => value.from === from && value.to === to)) {
      app.toast('That connector already exists.');
      return;
    }
    figure.body.edges.push({ from, to });
    noteChange(scene, root);
    render(app);
    root.querySelector('[data-figure-connect] select').focus();
  };
  root.querySelectorAll('[data-figure-remove-edge]').forEach(button => button.onclick = () => {
    figure.body.edges.splice(Number(button.dataset.figureRemoveEdge), 1);
    noteChange(scene, root);
    render(app);
    root.querySelector('[data-figure-connect] select').focus();
  });
  root.querySelector('[data-figure-save]').onclick = async () => {
    try { await save(app, scene, root); app.toast('Figure saved.'); }
    catch (error) { app.toast(error.message); }
  };
  root.querySelector('[data-figure-insert]')?.addEventListener('submit', async event => {
    event.preventDefault();
    const section = String(new FormData(event.currentTarget).get('section'));
    const doc = app.state.docs.find(value => value.id === section);
    if (!doc) return;
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    try {
      const title = figure.title.trim() || 'Figure';
      const blob = await png(figure);
      const image = await app.uploadImage(new File([blob], filename(title) + '.png', { type: 'image/png' }));
      if (!/^\/media\/[a-z0-9-]+$/i.test(image)) throw new Error('The figure image was not saved.');
      const html = app.safeHtml(doc.html || '') + `<p><img src="${escape(image)}" alt="${escape(title)}"></p><p><em>${escape(title)}</em></p>`;
      await app.saveDoc({ id: doc.id, title: doc.title, html, version: doc.version });
      app.toast('Figure inserted into ' + doc.title + '.');
    } catch (error) { app.toast(error.message); }
    finally { button.disabled = false; }
  });

  let dragging;
  function point(event) {
    const svg = boardNode.querySelector('svg');
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  }
  boardNode.addEventListener('pointerdown', event => {
    const hit = event.target.closest('[data-figure-node]');
    if (!hit || event.button !== 0) return;
    const value = figure.body.nodes.find(item => item.id === hit.dataset.figureNode);
    const at = point(event);
    if (!value || !at) return;
    event.preventDefault();
    dragging = { value, pointer: event.pointerId, x: at.x - value.x, y: at.y - value.y, moved: false };
    scene.selected = value.id;
    boardNode.setPointerCapture(event.pointerId);
  });
  boardNode.addEventListener('pointermove', event => {
    if (!dragging || dragging.pointer !== event.pointerId) return;
    const at = point(event);
    if (!at) return;
    const { value } = dragging;
    const x = coord(at.x - dragging.x, board.width - box.width);
    const y = coord(at.y - dragging.y, board.height - box.height);
    if (value.x === x && value.y === y) return;
    value.x = x;
    value.y = y;
    dragging.moved = true;
    redraw();
  });
  const endPointer = event => {
    if (!dragging || dragging.pointer !== event.pointerId) return;
    if (dragging.moved) noteChange(scene, root);
    const id = dragging.value.id;
    dragging = null;
    render(app);
    root.querySelector('[data-figure-node="' + id + '"]')?.focus({ preventScroll: true });
  };
  boardNode.addEventListener('pointerup', endPointer);
  boardNode.addEventListener('pointercancel', endPointer);
  boardNode.addEventListener('keydown', event => {
    const id = event.target.closest('[data-figure-node]')?.dataset.figureNode;
    if (!id) return;
    const value = figure.body.nodes.find(item => item.id === id);
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      scene.selected = id;
      render(app);
      root.querySelector('[data-figure-label]').focus();
    } else if (Object.hasOwn(steps, event.key)) {
      event.preventDefault();
      const speed = event.shiftKey ? 16 : 4;
      const [x, y] = steps[event.key];
      value.x = coord(value.x + x * speed, board.width - box.width);
      value.y = coord(value.y + y * speed, board.height - box.height);
      scene.selected = id;
      noteChange(scene, root);
      redraw(id);
    }
  });
}

export function renderFigures(app) {
  const scene = getScene(app);
  if (scene.loaded) { render(app); return; }
  app.main.innerHTML = '<section class="card figure-empty" role="status">Loading figures…</section>';
  const placeholder = app.main.firstElementChild;
  app.request('/api/workshop', undefined, 'GET').then(result => {
    scene.records = (result.records || []).filter(record => record.kind === 'figure').map(normalizeFigure);
    scene.current = scene.records.length ? normalizeFigure(scene.records[0]) : writable(app) ? draft('selection') : null;
    scene.selected = scene.current?.body.nodes[0]?.id || '';
    scene.loaded = true;
    if (placeholder.isConnected) render(app);
  }).catch(error => {
    if (!placeholder.isConnected) return;
    placeholder.textContent = 'Could not load figures. ' + error.message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn';
    retry.textContent = 'Retry';
    retry.onclick = () => renderFigures(app);
    placeholder.append(retry);
  });
}

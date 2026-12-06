import { manuscriptDocx } from "./docx.js";

const editors = new WeakMap();
const maxImageSize = 4 * 1024 * 1024;
const imageFormats = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const editorActions = [
  ["bold", "B", "Bold"],
  ["italic", "I", "Italic"],
  ["underline", "U", "Underline"],
  ["insertUnorderedList", "• List", "Bulleted list"],
  ["insertOrderedList", "1. List", "Numbered list"],
  ["formatBlock:blockquote", "Quote", "Blockquote"],
  ["undo", "Undo", "Undo"],
];

function editorSession(app) {
  let session = editors.get(app);
  if (!session) {
    session = {};
    editors.set(app, session);
    window.addEventListener("beforeunload", (event) => {
      if (session.active?.saver?.dirty() || session.active?.uploadJob) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
  }
  return session;
}

export async function flushWriting(app) {
  const active = editorSession(app).active;
  if (!active) return true;
  if (active.uploadJob) await active.uploadJob;
  return active.saver ? active.saver.flush() : true;
}

export function refreshWriting(app) {
  const scene = editorSession(app).active;
  if (scene?.root.isConnected && !scene.saver?.dirty() && !scene.uploadJob) {
    renderWriting(scene.view, app);
  }
}

function createSaver({ version, status, persist, onCommit }) {
  let pending;
  let work;
  let timer;

  async function flush() {
    clearTimeout(timer);
    if (work) return work;
    if (!pending) return true;

    work = (async () => {
      while (pending) {
        const snapshot = pending;
        pending = undefined;
        status("Saving…", "saving");
        try {
          const row = await persist({ ...snapshot, version });
          version = row.version;
          onCommit(row);
          if (!pending) status("Saved", "saved");
        } catch (error) {
          pending ??= snapshot;
          status(error.message || "Could not save. Select Save to retry.", "error");
          return false;
        }
      }
      return true;
    })().finally(() => { work = undefined; });
    return work;
  }

  return {
    queue(value) {
      pending = value;
      status("Unsaved changes", "pending");
      clearTimeout(timer);
      timer = setTimeout(flush, 650);
    },
    clearUnsent() {
      if (work) return false;
      pending = undefined;
      clearTimeout(timer);
      status("Ready to write", "saved");
      return true;
    },
    flush,
    dirty: () => Boolean(pending || work),
  };
}

function writeStatus(root, text, mode) {
  const status = root.querySelector("[data-writing-status]");
  if (!status) return;
  status.textContent = text;
  status.dataset.mode = mode;
}

function dateLabel(app, value) {
  return value ? app.formatDate(value) : "";
}

function wordCount(node) {
  const text = node.innerText.trim();
  return text ? text.split(/\s+/u).length : 0;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileStem(title) {
  return title.trim().replace(/[^a-z0-9\p{L} -]/giu, "").replace(/\s+/g, "-").slice(0, 70) || "FedTRACE-Dx";
}

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("An image could not be embedded."));
    reader.readAsDataURL(blob);
  });
}

function documentHtml(app, title, body) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${app.escape(title)}</title>
<style>body{max-width:760px;margin:2.5rem auto;padding:0 1.25rem;color:#162227;font:12pt/1.6 Georgia,serif}h1,h2,h3{line-height:1.25}img{max-width:100%;height:auto}blockquote{margin-left:0;padding-left:1em;border-left:3px solid #9ca3af}@media print{body{margin:0;padding:0}img{break-inside:avoid}h2,h3{break-after:avoid}}</style>
<body><h1>${app.escape(title)}</h1>${body}</body></html>`;
}

async function exportDocument(app, title, html) {
  const template = document.createElement("template");
  template.innerHTML = app.safeHtml(html);
  await Promise.all([...template.content.querySelectorAll("img")].map(async (image) => {
    if (image.src.startsWith("data:")) return;
    const response = await fetch(image.src, { credentials: "same-origin" });
    if (!response.ok) throw new Error("An image could not be downloaded. Try opening it in the manuscript.");
    image.src = await dataUrl(await response.blob());
  }));
  download(new Blob([documentHtml(app, title, template.innerHTML)], { type: "text/html;charset=utf-8" }), safeFileStem(title) + ".html");
}

function printDocument(app, title, html) {
  const frame = document.createElement("iframe");
  frame.title = "Manuscript print preview";
  frame.className = "research-print-frame";
  frame.addEventListener("load", () => {
    frame.contentWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
    frame.contentWindow.focus();
    frame.contentWindow.print();
  }, { once: true });
  frame.srcdoc = documentHtml(app, title, app.safeHtml(html));
  document.body.append(frame);
}

function header(kicker, title, subtitle, actions) {
  return `<header class="view-header writing-header">
    <div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p class="muted">${subtitle}</p></div>
    <div class="writing-actions">${actions}</div>
  </header>`;
}

const outlineId = "ieee-manuscript-order";
const ieeeAccess = "https://ieeeaccess.ieee.org/authors/submission-guidelines/";

function orderedDocs(docs, outline) {
  const remaining = new Map(docs.map(doc => [doc.id, doc]));
  const result = [];
  const ids = Array.isArray(outline?.body?.ids) ? outline.body.ids : [];
  for (const id of ids) {
    if (!remaining.has(id)) continue;
    result.push(remaining.get(id));
    remaining.delete(id);
  }
  return [...result, ...remaining.values()];
}

function docPicker(docs, id, app, canEdit) {
  if (!docs.length) return '<p class="muted writing-list-empty">Create a section to start your manuscript.</p>';
  return docs.map((doc, index) => `<div class="writing-picker-row">
      <button type="button" class="writing-picker-item" data-doc-id="${app.escape(doc.id)}" ${doc.id === id ? 'aria-current="true"' : ""}>
        <span class="writing-doc-mark" aria-hidden="true"></span><span>${app.escape(doc.title)}</span>
      </button>
      ${canEdit ? `<div class="writing-order-actions">
        <button type="button" data-order-id="${app.escape(doc.id)}" data-order-step="-1" aria-label="Move ${app.escape(doc.title)} up" title="Move up" ${index === 0 ? "disabled" : ""}>↑</button>
        <button type="button" data-order-id="${app.escape(doc.id)}" data-order-step="1" aria-label="Move ${app.escape(doc.title)} down" title="Move down" ${index === docs.length - 1 ? "disabled" : ""}>↓</button>
      </div>` : ""}
    </div>`).join("");
}

function paperReference(paper) {
  const title = paper.title?.trim() || paper.id;
  const authors = paper.authors?.trim();
  const venue = paper.venue?.trim();
  const year = String(paper.year ?? "").trim();
  const doi = paper.doi?.trim();
  return [authors, `“${title}”`, venue, year, doi ? "doi " + doi : ""].filter(Boolean).join(", ") + ".";
}

export function formatDraftCitations(html, papers) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const byId = new Map(papers.map(paper => [paper.id, paper]));
  const cited = new Map();
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  for (const node of textNodes) {
    node.data = node.data.replace(/\[(FTD-\d{3,5})\]/gi, (full, rawId) => {
      const id = rawId.toUpperCase();
      if (!byId.has(id)) return full;
      if (!cited.has(id)) cited.set(id, cited.size + 1);
      return `[${cited.get(id)}]`;
    });
  }
  if (cited.size) {
    const heading = document.createElement("h2");
    heading.textContent = "References";
    template.content.append(heading);
    for (const [id, index] of cited) {
      const entry = document.createElement("p");
      entry.textContent = `[${index}] ` + paperReference(byId.get(id));
      template.content.append(entry);
    }
  }
  return template.innerHTML;
}

function renderManuscript(app) {
  const { ui, state } = app;
  const canEdit = state.user.role !== "reader";
  const selected = state.docs.find((doc) => doc.id === ui.activeDocId) || state.docs[0];
  if (selected) ui.activeDocId = selected.id;

  app.main.innerHTML = `<section class="research-writing" data-writing-view="manuscript">
    ${header("WRITING DESK", "Manuscript", "Organize the IEEE review, cite your evidence and export an editable draft.",
      `${selected ? '<button type="button" class="btn btn-primary" data-word>Download Word</button><button type="button" class="btn" data-export>HTML</button><button type="button" class="btn" data-print>Print / PDF</button>' : ""}${canEdit ? '<button type="button" class="btn btn-primary" data-new-doc>New section</button>' : ""}`)}
    <div class="writing-layout">
      <aside class="card writing-rail" aria-label="Manuscript sections">
        <div class="writing-rail-header"><h2>Sections</h2><span class="badge">${state.docs.length}</span></div>
        <nav class="writing-picker" data-doc-picker>${docPicker(orderedDocs(state.docs, ui.manuscriptOutline), selected?.id, app, false)}</nav>
        <div class="writing-rail-help">
          <a href="#guide">See the writing guide</a>
          <a href="${ieeeAccess}" target="_blank" rel="noopener noreferrer">Official IEEE Access template</a>
          <span>Apply the journal template before submission.</span>
        </div>
      </aside>
      ${selected ? `<div class="card writing-office">
        <div class="writing-office-top"><div><span class="writing-document-label">Shared draft</span><p class="writing-save-state" role="status" data-writing-status>${selected.updatedAt ? "Last updated " + app.escape(dateLabel(app, selected.updatedAt)) : "Ready to write"}</p></div>
          <div class="writing-actions">${canEdit ? '<button type="button" class="btn writing-save" data-save-doc>Save</button>' : ""}<button type="button" class="btn writing-ai" data-ai>Ask assistant</button></div>
        </div>
        ${canEdit ? `<div class="writing-toolbar" role="group" aria-label="Text formatting">
          <label class="writing-style"><span class="writing-sr-only">Paragraph style</span><select data-style tabindex="0"><option value="p">Paragraph</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option></select></label>
          <span class="writing-toolbar-rule" aria-hidden="true"></span>
          ${editorActions.map(([value, label, hint]) => `<button type="button" data-cmd="${value}" title="${hint}" aria-label="${hint}">${label}</button>`).join("")}
          <span class="writing-toolbar-rule" aria-hidden="true"></span>
          <button type="button" data-cmd="link">Link</button><button type="button" data-add-citation>Insert citation</button><button type="button" data-add-image>Add image</button>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-image-picker hidden>
        </div>` : ""}
        <div class="writing-paper-wrap"><article class="writing-paper">
          <label class="writing-sr-only" for="draft-title">Section title</label>
          <input id="draft-title" class="writing-title" value="${app.escape(selected.title)}" maxlength="120" ${canEdit ? "" : "readonly"}>
          <div class="writing-body" data-draft-text role="textbox" aria-label="Manuscript text" aria-multiline="true" aria-readonly="${!canEdit}" contenteditable="${canEdit}" spellcheck="true" data-placeholder="Start writing or paste a screenshot…">${app.safeHtml(selected.html)}</div>
        </article></div>
        <footer class="writing-office-foot"><span data-word-count></span><span>${canEdit ? "Citations use paper IDs in the editor and reference numbers in exports." : "Read-only access"}</span></footer>
        ${canEdit ? `<dialog class="writing-cite-dialog" aria-labelledby="writing-cite-heading">
          <form method="dialog" data-citation-form>
            <h2 id="writing-cite-heading">Insert a paper citation</h2>
            <label>Paper ID or title<input type="search" required list="writing-paper-suggestions" data-citation-input autocomplete="off"></label>
            <datalist id="writing-paper-suggestions"></datalist>
            <p class="muted" data-citation-error aria-live="polite"></p>
            <div class="writing-actions"><button type="button" class="btn" data-citation-cancel>Cancel</button><button type="submit" class="btn btn-primary">Insert citation</button></div>
          </form>
        </dialog>` : ""}
      </div>` : '<section class="card writing-empty"><h2>No manuscript sections yet</h2><p class="muted">The draft will appear here when a collaborator adds a section.</p></section>'}
    </div>
  </section>`;
  const root = app.main.firstElementChild;
  const scene = { view: "manuscript", root };
  editorSession(app).active = scene;

  root.querySelector("[data-new-doc]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (!await flushWriting(app)) return;
      const saved = await app.saveDoc({ id: crypto.randomUUID(), title: "Untitled section", html: "<p></p>", version: 0 });
      ui.activeDocId = saved.id;
      renderManuscript(app);
      const field = app.main.querySelector("#draft-title");
      field.focus();
      field.select();
    } catch (error) {
      app.toast(error.message || "Could not create a section.");
    } finally {
      button.disabled = false;
    }
  });

  const sectionPicker = root.querySelector("[data-doc-picker]");
  let outlineReady = false;
  let outlineSaving = false;
  function showOutline() {
    if (!root.isConnected) return;
    sectionPicker.innerHTML = docPicker(orderedDocs(state.docs, ui.manuscriptOutline), selected?.id, app, outlineReady && canEdit);
  }
  async function loadOutline() {
    const result = await app.request("/api/workshop", undefined, "GET");
    if (!root.isConnected) return;
    ui.manuscriptOutline = result.records.find(record => record.id === outlineId);
    outlineReady = true;
    showOutline();
  }
  if (app.request) void loadOutline().catch(() => {});
  sectionPicker.addEventListener("click", async (event) => {
    const reorder = event.target.closest("[data-order-id]");
    if (reorder) {
      if (outlineSaving || !outlineReady || !canEdit) return;
      const ids = orderedDocs(state.docs, ui.manuscriptOutline).map(doc => doc.id);
      const source = ids.indexOf(reorder.dataset.orderId);
      const target = source + Number(reorder.dataset.orderStep);
      if (source < 0 || target < 0 || target >= ids.length) return;
      [ids[source], ids[target]] = [ids[target], ids[source]];
      outlineSaving = true;
      sectionPicker.setAttribute("aria-busy", "true");
      try {
        ui.manuscriptOutline = await app.request("/api/workshop", {
          id: outlineId, kind: "outline", title: "Manuscript section order", body: { ids }, version: ui.manuscriptOutline?.version ?? 0
        });
        showOutline();
        const focus = [...sectionPicker.querySelectorAll("[data-order-id]")].find(button => (
          button.dataset.orderId === reorder.dataset.orderId && button.dataset.orderStep === reorder.dataset.orderStep && !button.disabled
        ));
        (focus || [...sectionPicker.querySelectorAll("[data-doc-id]")].find(button => button.dataset.docId === reorder.dataset.orderId))?.focus();
        app.toast("Shared section order saved.");
      } catch (error) {
        if (error.status === 409) await loadOutline().catch(() => {});
        app.toast(error.message || "Could not update the section order.");
      } finally {
        outlineSaving = false;
        sectionPicker.removeAttribute("aria-busy");
      }
      return;
    }
    const button = event.target.closest("[data-doc-id]");
    if (!button || button.dataset.docId === ui.activeDocId || !await flushWriting(app)) return;
    ui.activeDocId = button.dataset.docId;
    renderManuscript(app);
  });

  if (!selected) return;
  const page = root.querySelector("[data-draft-text]");
  const title = root.querySelector("#draft-title");
  const count = root.querySelector("[data-word-count]");
  const titleText = () => title.value.trim() || "Untitled section";
  const updateWords = () => { count.textContent = `${wordCount(page).toLocaleString()} words`; };
  updateWords();

  if (canEdit) {
    scene.saver = createSaver({
      version: selected.version || 0,
      status: (text, mode) => writeStatus(root, text, mode),
      persist: (change) => app.saveDoc(change),
      onCommit(row) {
        const target = [...root.querySelectorAll("[data-doc-id]")].find((button) => button.dataset.docId === row.id);
        if (target) target.lastElementChild.textContent = row.title;
      },
    });
    const queueChange = () => {
      updateWords();
      scene.saver.queue({ id: selected.id, title: titleText(), html: app.safeHtml(page.innerHTML) });
    };
    title.addEventListener("input", queueChange);
    page.addEventListener("input", queueChange);
    bindFormatting(app, scene, page, queueChange);
    root.querySelector("[data-save-doc]").addEventListener("click", () => scene.saver.flush());
    root.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void scene.saver.flush();
      }
    });
  }

  root.querySelector("[data-ai]").addEventListener("pointerdown", (event) => event.preventDefault());
  root.querySelector("[data-ai]").addEventListener("click", async () => {
    const selection = window.getSelection();
    const withinPage = selection?.anchorNode && page.contains(selection.anchorNode) && page.contains(selection.focusNode);
    const selectedText = withinPage ? selection.toString().slice(0, 3500) : "";
    if (await flushWriting(app)) app.openAssistant({ docId: selected.id, selection: selectedText });
  });

  const draftTitle = "FedTRACE-Dx Manuscript";
  const fullDraft = () => formatDraftCitations(orderedDocs(app.state.docs, ui.manuscriptOutline).map((doc) => {
    const current = doc.id === selected.id;
    const heading = current ? titleText() : doc.title;
    const content = current ? page.innerHTML : doc.html;
    return `<h2>${app.escape(heading)}</h2>${app.safeHtml(content)}`;
  }).join(""), app.data?.papers || []);

  root.querySelector("[data-word]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (scene.uploadJob) await scene.uploadJob;
      const file = await manuscriptDocx(draftTitle, fullDraft());
      download(file, safeFileStem(draftTitle) + ".docx");
    } catch (error) {
      app.toast(error.message || "Could not export the Word manuscript.");
    } finally {
      button.disabled = false;
    }
  });

  root.querySelector("[data-export]").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      if (scene.uploadJob) await scene.uploadJob;
      await exportDocument(app, draftTitle, fullDraft());
    } catch (error) {
      app.toast(error.message || "Could not export the manuscript.");
    } finally {
      button.disabled = false;
    }
  });
  root.querySelector("[data-print]").addEventListener("click", async () => {
    if (scene.uploadJob) await scene.uploadJob;
    printDocument(app, draftTitle, fullDraft());
  });
}

function bindFormatting(app, scene, page, queueChange) {
  const { root } = scene;
  let cursor;

  const remember = () => {
    const selection = window.getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (page.contains(range.startContainer) && page.contains(range.endContainer)) cursor = range.cloneRange();
  };
  function restore(range = cursor) {
    page.focus();
    const selection = window.getSelection();
    if (range && page.contains(range.startContainer) && page.contains(range.endContainer)) {
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      const end = document.createRange();
      end.selectNodeContents(page);
      end.collapse(false);
      selection.removeAllRanges();
      selection.addRange(end);
    }
  }

  function apply(command, value) {
    restore();
    document.execCommand(command, false, value);
    remember();
    queueChange();
  }

  function insertImage(file) {
    if (!imageFormats.has(file.type) || file.size > maxImageSize) {
      app.toast("Choose a PNG, JPEG, WebP, or GIF image up to 4 MB.");
      return;
    }
    if (scene.uploadJob) {
      app.toast("Wait for the current image upload to finish.");
      return;
    }
    remember();
    const position = cursor?.cloneRange();
    writeStatus(root, "Uploading image…", "saving");
    scene.uploadJob = (async () => {
      try {
        const url = await app.uploadImage(file);
        if (!page.isConnected) return;
        restore(position);
        const alt = file.name && !/^image\.png$/i.test(file.name) ? file.name.replace(/\.[^.]+$/, "") : "Pasted research image";
        document.execCommand("insertHTML", false, `<img src="${app.escape(url)}" alt="${app.escape(alt)}"><p><br></p>`);
        remember();
        queueChange();
      } catch (error) {
        writeStatus(root, error.message || "Image upload failed.", "error");
      }
    })().finally(() => { scene.uploadJob = undefined; });
  }

  page.addEventListener("keyup", remember);
  page.addEventListener("pointerup", remember);
  page.addEventListener("blur", remember);
  root.querySelector(".writing-toolbar").addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) {
      remember();
      event.preventDefault();
    }
  });
  root.querySelector("[data-style]").addEventListener("change", (event) => apply("formatBlock", event.target.value));
  root.querySelectorAll("[data-cmd]").forEach((button) => button.addEventListener("click", () => {
    const [command, value] = button.dataset.cmd.split(":");
    if (command !== "link") {
      apply(command, value);
      return;
    }
    const input = window.prompt("Paste a publication link or DOI address.");
    if (!input) return;
    let url;
    try { url = new URL(input.trim()); } catch { app.toast("Enter a complete web address."); return; }
    if (!["https:", "http:"].includes(url.protocol)) { app.toast("Use an HTTPS or HTTP link."); return; }
    if (cursor?.collapsed === false) apply("createLink", url.href);
    else apply("insertHTML", `<a href="${app.escape(url.href)}">${app.escape(url.href)}</a>`);
  }));

  const cite = root.querySelector(".writing-cite-dialog");
  const citeInput = cite.querySelector("[data-citation-input]");
  const citeError = cite.querySelector("[data-citation-error]");
  const papers = app.data?.papers || [];
  cite.querySelector("datalist").innerHTML = papers.map(paper => `<option value="${app.escape(paper.id)}" label="${app.escape(paper.title)}"></option>`).join("");
  root.querySelector("[data-add-citation]").addEventListener("click", () => {
    citeInput.value = "";
    citeError.textContent = "";
    cite.showModal();
    citeInput.focus();
  });
  cite.querySelector("[data-citation-cancel]").addEventListener("click", () => cite.close());
  cite.querySelector("[data-citation-form]").addEventListener("submit", event => {
    event.preventDefault();
    const query = citeInput.value.trim().toLowerCase();
    if (!query) return;
    const exact = papers.find(paper => paper.id.toLowerCase() === query || paper.title.toLowerCase() === query);
    const matches = exact ? [exact] : papers.filter(paper => paper.title.toLowerCase().includes(query));
    if (matches.length !== 1) {
      citeError.textContent = matches.length ? "More than one paper matches. Choose one using its FTD ID." : "No catalog paper matches that ID or title.";
      return;
    }
    cite.close();
    if (cursor && !cursor.collapsed) cursor.collapse(false);
    apply("insertText", `[${matches[0].id}]`);
  });

  const picker = root.querySelector("[data-image-picker]");
  root.querySelector("[data-add-image]").addEventListener("click", () => picker.click());
  picker.addEventListener("change", () => {
    if (picker.files[0]) insertImage(picker.files[0]);
    picker.value = "";
  });
  page.addEventListener("paste", (event) => {
    const file = [...event.clipboardData.files].find((item) => item.type.startsWith("image/"));
    event.preventDefault();
    if (file) {
      insertImage(file);
      return;
    }
    remember();
    apply("insertText", event.clipboardData.getData("text/plain"));
  });
  page.addEventListener("dragover", (event) => {
    if (event.dataTransfer.types.includes("Files")) event.preventDefault();
  });
  page.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = [...event.dataTransfer.files].find((item) => item.type.startsWith("image/"));
    if (file) insertImage(file);
  });
}

function noteItems(notes, query, currentId, app) {
  const term = query.trim().toLocaleLowerCase();
  const sorted = [...notes].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const visible = sorted.filter((note) => `${note.title} ${note.body} ${note.paperId || ""}`.toLocaleLowerCase().includes(term));
  if (!visible.length) {
    return `<p class="muted writing-list-empty">${term ? "No matching notes." : "No saved notes yet."}</p>`;
  }
  return visible.map((note) => `<button type="button" class="writing-picker-item writing-note-item" data-note-id="${app.escape(note.id)}" ${currentId === note.id ? 'aria-current="true"' : ""}>
    <span><strong>${app.escape(note.title)}</strong>
      <small>${app.escape(note.paperId || "General note")}${note.updatedAt ? " · " + app.escape(dateLabel(app, note.updatedAt)) : ""}</small></span>
  </button>`).join("");
}

function paperOptions(papers, currentId, app) {
  return '<option value="">General note</option>' + papers.map((paper) =>
    `<option value="${app.escape(paper.id)}" ${paper.id === currentId ? "selected" : ""}>${app.escape(paper.id + " · " + paper.title)}</option>`
  ).join("");
}

function newNote(app, paperId = "") {
  app.ui.newNoteDraft = { id: crypto.randomUUID(), title: "", body: "", paperId, version: 0 };
  app.ui.activeNoteId = app.ui.newNoteDraft.id;
}

function renderNotes(app) {
  const { state, ui } = app;
  const canEdit = state.user.role !== "reader";
  if (Object.hasOwn(ui, "notePaper")) {
    const paperId = ui.notePaper || "";
    delete ui.notePaper;
    const linked = paperId && [...state.notes]
      .filter((note) => note.paperId === paperId)
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
    if (linked) ui.activeNoteId = linked.id;
    else if (canEdit) newNote(app, paperId);
  }

  const selected = state.notes.find((note) => note.id === ui.activeNoteId)
    || (canEdit && ui.newNoteDraft?.id === ui.activeNoteId ? ui.newNoteDraft : undefined)
    || state.notes[0];
  ui.activeNoteId = selected?.id;
  const isNew = Boolean(selected && !selected.version);
  const noteHelper = selected?.paperId && state.notes.filter((note) => note.paperId === selected.paperId).length > 1
    ? "You can keep multiple reading notes for the same paper. Search by paper ID in the list." : "Capture the main finding, its limits, and the page or figure that supports your note.";

  app.main.innerHTML = `<section class="research-writing" data-writing-view="notes">
    ${header("READING JOURNAL", "Notes", "Keep track of paper findings, review decisions, and ideas for your manuscript.",
      canEdit ? '<button type="button" class="btn btn-primary" data-new-note>New note</button>' : "")}
    <div class="writing-layout writing-notes-layout">
      <aside class="card writing-rail" aria-label="Workspace notes">
        <div class="writing-rail-header"><h2>All notes</h2><span class="badge" data-note-count>${state.notes.length}</span></div>
        <label class="writing-note-search"><span class="writing-sr-only">Search notes</span><input type="search" class="field" data-note-search placeholder="Find a note or paper ID" value="${app.escape(ui.noteQuery || "")}"></label>
        <nav class="writing-picker" data-note-picker>${noteItems(state.notes, ui.noteQuery || "", selected?.id, app)}</nav>
      </aside>
      ${selected ? `<div class="card writing-note-editor">
        <div class="writing-office-top"><div><span class="writing-document-label">${isNew ? "New note" : "Reading note"}</span><p class="writing-save-state" role="status" data-writing-status>${selected.updatedAt ? "Last updated " + app.escape(dateLabel(app, selected.updatedAt)) : "Ready to write"}</p></div>
          ${canEdit ? '<div class="writing-actions"><button type="button" class="btn" data-download-note hidden>Download note</button><button type="button" class="btn writing-save" data-save-note>Save</button></div>' : ""}
        </div>
        <div class="writing-note-fields">
          <label>Title<input class="field" data-note-title value="${app.escape(selected.title || "")}" maxlength="120" placeholder="What is this note about?" ${canEdit ? "" : "readonly"}></label>
          <label>Linked paper<select class="field" data-note-paper ${canEdit ? "" : "disabled"}>${paperOptions(app.data.papers, selected.paperId, app)}</select></label>
          <label>Note<textarea class="field" data-note-body maxlength="20000" ${canEdit ? "" : "readonly"} placeholder="Example: The authors report confidence calibration on a held-out set. Check the subgroup sizes in Table 2.">${app.escape(selected.body || "")}</textarea></label>
          <p class="writing-note-hint muted">${noteHelper}</p>
        </div>
        <footer class="writing-office-foot"><span>${selected.author ? "By " + app.escape(typeof selected.author === "string" ? selected.author : selected.author.name || "") : canEdit ? "Shared with your workspace" : "Read-only access"}</span>
          ${canEdit ? '<button type="button" class="writing-danger" data-delete-note>Delete note</button>' : ""}</footer>
      </div>` : `<section class="card writing-empty"><h2>No notes yet</h2><p class="muted">${canEdit ? "Start a general note here, or open a paper to attach a note to it." : "Notes from workspace contributors will appear here."}</p>
        ${canEdit ? '<button type="button" class="btn btn-primary" data-first-note>Write a note</button>' : ""}</section>`}
    </div>
  </section>`;

  const root = app.main.firstElementChild;
  const scene = { view: "notes", root };
  editorSession(app).active = scene;
  const list = root.querySelector("[data-note-picker]");
  const updateList = () => {
    root.querySelector("[data-note-count]").textContent = app.state.notes.length;
    list.innerHTML = noteItems(app.state.notes, ui.noteQuery || "", ui.activeNoteId, app);
  };

  root.querySelector("[data-note-search]").addEventListener("input", (event) => {
    ui.noteQuery = event.target.value;
    updateList();
  });
  list.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-note-id]");
    if (!button || button.dataset.noteId === ui.activeNoteId || !await flushWriting(app)) return;
    ui.activeNoteId = button.dataset.noteId;
    renderNotes(app);
  });
  root.querySelectorAll("[data-new-note],[data-first-note]").forEach((button) => button.addEventListener("click", async () => {
    if (!await flushWriting(app)) return;
    newNote(app, root.querySelector("[data-note-paper]")?.value);
    renderNotes(app);
    app.main.querySelector("[data-note-title]").focus();
  }));

  if (!selected || !canEdit) return;

  const title = root.querySelector("[data-note-title]");
  const body = root.querySelector("[data-note-body]");
  const paper = root.querySelector("[data-note-paper]");
  const deleteButton = root.querySelector("[data-delete-note]");
  const downloadButton = root.querySelector("[data-download-note]");
  let latest = selected;
  scene.saver = createSaver({
    version: selected.version || 0,
    status(text, mode) {
      writeStatus(root, text, mode);
      downloadButton.hidden = mode !== "error";
    },
    persist: (change) => app.saveNote(change),
    onCommit(row) {
      latest = row;
      if (ui.newNoteDraft?.id === row.id) delete ui.newNoteDraft;
      updateList();
    },
  });

  const queueChange = () => {
    if (!latest.version && !title.value.trim() && !body.value.trim() && scene.saver.clearUnsent()) return;
    scene.saver.queue({
      id: selected.id,
      title: title.value.trim() || (paper.value ? `Note on ${paper.value}` : "Untitled note"),
      body: body.value,
      paperId: paper.value || "",
    });
  };
  title.addEventListener("input", queueChange);
  body.addEventListener("input", queueChange);
  paper.addEventListener("change", queueChange);
  downloadButton.addEventListener("click", () => {
    const heading = title.value.trim() || "Untitled note";
    const content = [heading, paper.value, "", body.value].join("\n");
    download(new Blob([content], { type: "text/plain;charset=utf-8" }), safeFileStem(heading) + ".txt");
  });
  root.querySelector("[data-save-note]").addEventListener("click", async () => {
    if (!latest.version && !title.value.trim() && !body.value.trim()) {
      app.toast("Add a title or some text first.");
      title.focus();
      return;
    }
    await scene.saver.flush();
  });

  deleteButton.addEventListener("click", async () => {
    if (!latest.version) scene.saver.clearUnsent();
    if (latest.version && !window.confirm("Delete this shared note?")) return;
    deleteButton.disabled = true;
    try {
      if (latest.version || scene.saver.dirty()) {
        if (!await scene.saver.flush()) return;
        if (latest.version) await app.deleteNote(latest);
      }
      if (ui.newNoteDraft?.id === selected.id) delete ui.newNoteDraft;
      ui.activeNoteId = undefined;
      renderNotes(app);
      app.toast("Note removed.");
    } catch (error) {
      app.toast(error.message || "Could not delete this note.");
    } finally {
      deleteButton.disabled = false;
    }
  });
}

export function renderWriting(view, app) {
  if (view === "manuscript") renderManuscript(app);
  if (view === "notes") renderNotes(app);
}

import {HttpError, aiSettings, askGroq, base64Url, clearGroqSettings, saveGroqSettings} from "./assistant.mjs";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const safeId = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const screeningOptions = new Set(["pending", "advance", "exclude", "uncertain"]);
const images = {
  "image/png": (b) => b[0] === 137 && b[1] === 80 && b[2] === 78 && b[3] === 71 && b[4] === 13 && b[5] === 10 && b[6] === 26 && b[7] === 10,
  "image/jpeg": (b) => b[0] === 255 && b[1] === 216 && b[2] === 255,
  "image/webp": (b) => textDecoder.decode(b.slice(0, 4)) === "RIFF" && textDecoder.decode(b.slice(8, 12)) === "WEBP",
  "image/gif": (b) => ["GIF87a", "GIF89a"].includes(textDecoder.decode(b.slice(0, 6))),
};

function responseHeaders(extra = {}) {
  return {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    ...extra,
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: responseHeaders({"Content-Type": "application/json; charset=utf-8"}),
  });
}

async function readBytes(request, limit) {
  const declared = Number(request.headers.get("content-length"));
  if (declared > limit) throw new HttpError(413, "This upload exceeds the size limit.");
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  let length = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new HttpError(413, "This upload exceeds the size limit.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function readJson(request, limit = 384 * 1024) {
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    throw new HttpError(415, "Send this request as JSON.");
  }
  const bytes = await readBytes(request, limit);
  try {
    const parsed = JSON.parse(textDecoder.decode(bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid data");
    return parsed;
  } catch {
    throw new HttpError(400, "The request contains invalid JSON.");
  }
}

function identity(request, env) {
  if (env.LOCAL_USER_EMAIL) {
    return {id: "local:" + env.LOCAL_USER_EMAIL, name: env.LOCAL_USER_NAME || "Local researcher"};
  }
  const id = request.headers.get("oai-authenticated-user-id");
  if (!id) return null;
  const email = request.headers.get("oai-authenticated-user-email") || "";
  let name = request.headers.get("oai-authenticated-user-full-name") || "";
  if (request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try { name = decodeURIComponent(name); } catch { name = ""; }
  }
  return {id, name: (name.trim() || email.split("@")[0].trim() || "Researcher").slice(0, 120)};
}

async function findMember(db, user, initialize = false) {
  const select = db.prepare("SELECT id, name, role FROM workspace_members WHERE id = ?").bind(user.id);
  const row = await select.first();
  if (row || !initialize) return row;
  await db.prepare(`INSERT OR IGNORE INTO workspace_members(id, name, role)
    SELECT ?, ?, 'owner' WHERE NOT EXISTS (SELECT 1 FROM workspace_members)`).bind(user.id, user.name).run();
  return select.first();
}

function authorize(member, level) {
  if (!member) throw new HttpError(403, "Redeem a workspace invite to continue.");
  if (level === "owner" && member.role !== "owner") throw new HttpError(403, "Only the workspace owner can do that.");
  if (level === "write" && member.role === "reader") throw new HttpError(403, "Your workspace role has read-only access.");
}

function isWrite(method) {
  return !["GET", "HEAD", "OPTIONS"].includes(method);
}

function verifyOrigin(request, url) {
  if (!isWrite(request.method)) return;
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site" || fetchSite === "same-site" || (origin && origin !== url.origin && fetchSite !== "same-origin")) {
    throw new HttpError(403, "Open the research workspace to make this change.");
  }
}

function stringValue(value, limit, label, required = false) {
  if (value === undefined && !required) return "";
  if (typeof value !== "string" || (required && !value.trim()) || value.length > limit) {
    throw new HttpError(400, label + " must be " + (required ? "between 1 and " : "at most ") + limit + " characters.");
  }
  return value;
}

function revisionInput(data) {
  const version = Number(data.version ?? 0);
  if (!Number.isSafeInteger(version) || version < 0) throw new HttpError(400, "Invalid revision.");
  const id = stringValue(data.id, 64, "Record ID", true);
  if (!safeId.test(id)) throw new HttpError(400, "Invalid record ID.");
  return {id, version};
}

function docView(row) {
  return {id: row.id, title: row.title, html: row.html, updatedAt: row.updated_at || "", version: row.version};
}

function noteView(row) {
  return {id: row.id, title: row.title, body: row.body, paperId: row.paper_id, author: row.author, updatedAt: row.updated_at, version: row.version};
}

function screeningView(row) {
  return {status: row.status, reason: row.reason, updatedAt: row.updated_at};
}

async function listState(env, member, seedMap) {
  const db = env.DB;
  const [documents, notes, screening, activity] = await db.batch([
    db.prepare("SELECT * FROM workspace_documents ORDER BY updated_at DESC"),
    db.prepare(`SELECT n.*, m.name AS author FROM workspace_notes n
      LEFT JOIN workspace_members m ON m.id = n.author_id ORDER BY n.updated_at DESC`),
    db.prepare("SELECT * FROM workspace_screening"),
    db.prepare(`SELECT * FROM (
      SELECT 'manuscript' AS type, d.id, d.title AS label, d.updated_at AS timestamp, m.name AS author
      FROM workspace_documents d LEFT JOIN workspace_members m ON m.id = d.updated_by
      UNION ALL
      SELECT 'note', n.id, n.title, n.updated_at, m.name
      FROM workspace_notes n LEFT JOIN workspace_members m ON m.id = n.updated_by
      UNION ALL
      SELECT 'screening', s.paper_id, s.status, s.updated_at, m.name
      FROM workspace_screening s LEFT JOIN workspace_members m ON m.id = s.updated_by
    ) ORDER BY timestamp DESC LIMIT 10`),
  ]);
  const docs = new Map(seedMap);
  for (const row of documents.results) docs.set(row.id, docView(row));
  const members = member.role === "owner" ? (await db.prepare(
    "SELECT id, name, role, joined_at AS joinedAt FROM workspace_members ORDER BY joined_at"
  ).all()).results : undefined;
  return {
    user: member,
    docs: [...docs.values()],
    notes: notes.results.map(noteView),
    screens: Object.fromEntries(screening.results.map((row) => [row.paper_id, screeningView(row)])),
    activity: activity.results,
    members,
    ...(await aiSettings(env)),
  };
}

async function saveDocument(db, data, member) {
  const {id, version} = revisionInput(data);
  const title = stringValue(data.title, 220, "Manuscript title", true).trim();
  const html = stringValue(data.html, 260000, "Manuscript");
  if (textEncoder.encode(html).byteLength > 320 * 1024) {
    throw new HttpError(413, "Split the manuscript into smaller sections to save it.");
  }
  const timestamp = new Date().toISOString();
  const statement = version === 0
    ? db.prepare(`INSERT INTO workspace_documents(id, title, html, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING *`).bind(id, title, html, timestamp, member.id)
    : db.prepare(`UPDATE workspace_documents SET title = ?, html = ?, updated_at = ?,
        updated_by = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING *`).bind(
      title, html, timestamp, member.id, id, version
    );
  const saved = await statement.first();
  if (!saved) throw new HttpError(409, "A collaborator saved a newer version. Reload before applying this change.");
  return docView(saved);
}

async function saveNote(db, data, member, knownPapers) {
  const {id, version} = revisionInput(data);
  const title = stringValue(data.title, 200, "Note title", true).trim();
  const body = stringValue(data.body, 26000, "Note body");
  const paperId = stringValue(data.paperId ?? "", 16, "Paper ID");
  if (paperId && !knownPapers.has(paperId)) throw new HttpError(400, "Choose a paper from the library.");
  const timestamp = new Date().toISOString();
  const statement = version === 0
    ? db.prepare(`INSERT INTO workspace_notes(id, title, body, paper_id, author_id, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING *`).bind(id, title, body, paperId, member.id, timestamp, member.id)
    : db.prepare(`UPDATE workspace_notes SET title = ?, body = ?, paper_id = ?, updated_at = ?,
        updated_by = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING *`).bind(
      title, body, paperId, timestamp, member.id, id, version
    );
  const saved = await statement.first();
  if (!saved) throw new HttpError(409, "A collaborator saved a newer version. Reload before applying this change.");
  const original = await db.prepare("SELECT name FROM workspace_members WHERE id = ?").bind(saved.author_id).first();
  return noteView({...saved, author: original?.name || member.name});
}

async function removeNote(db, id, data) {
  const {version} = revisionInput({id, version: data.version});
  const deleted = await db.prepare("DELETE FROM workspace_notes WHERE id = ? AND version = ? RETURNING id").bind(id, version).first();
  if (!deleted) throw new HttpError(409, "This note changed or was removed by a collaborator. Reload your notes.");
  return {ok: true};
}

async function saveScreening(db, data, member, knownPapers) {
  const paperId = data.paperId ?? data.id;
  if (!knownPapers.has(paperId)) throw new HttpError(404, "Paper not found.");
  if (!screeningOptions.has(data.status)) throw new HttpError(400, "Choose a valid review decision.");
  const reason = stringValue(data.reason ?? "", 1600, "Review reason").trim();
  const saved = await db.prepare(`INSERT INTO workspace_screening(paper_id, status, reason, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(paper_id) DO UPDATE SET status = excluded.status,
      reason = excluded.reason, updated_at = excluded.updated_at, updated_by = excluded.updated_by RETURNING *`).bind(
    paperId, data.status, reason, new Date().toISOString(), member.id
  ).first();
  return screeningView(saved);
}

async function getHash(value) {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", textEncoder.encode(value))));
}

async function inviteUser(db, data) {
  if (!["reader", "editor"].includes(data.role)) throw new HttpError(400, "Choose reader or editor access.");
  const code = base64Url(crypto.getRandomValues(new Uint8Array(24)));
  const expires = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60;
  await db.prepare("INSERT INTO workspace_invites(token_hash, role, expires_at) VALUES (?, ?, ?)")
    .bind(await getHash(code), data.role, expires).run();
  return {code, role: data.role, expiresAt: new Date(expires * 1000).toISOString()};
}

async function redeemInvite(db, user, data) {
  const code = String(data.code || "").trim();
  if (!/^[a-zA-Z0-9_-]{32}$/.test(code)) throw new HttpError(400, "Enter a valid invitation code.");
  const hash = await getHash(code);
  const now = Math.floor(Date.now() / 1000);
  const actions = await db.batch([
    db.prepare(`UPDATE workspace_invites SET redeemed_user = ?
      WHERE token_hash = ? AND expires_at >= ? AND redeemed_user IS NULL RETURNING token_hash`).bind(user.id, hash, now),
    db.prepare(`INSERT OR IGNORE INTO workspace_members(id, name, role)
      SELECT ?, ?, role FROM workspace_invites WHERE token_hash = ? AND redeemed_user = ? AND expires_at >= ? RETURNING id`).bind(
      user.id, user.name, hash, user.id, now
    ),
  ]);
  if (!actions[0].results?.length && !actions[1].results?.length) throw new HttpError(400, "This invitation has expired or has already been used.");
  return {user: await findMember(db, user)};
}

async function uploadImage(request, env) {
  if (!env.BUCKET) throw new HttpError(503, "Image storage is unavailable.");
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) throw new HttpError(415, "Choose an image file.");
  const maxImageSize = 8 * 1024 * 1024;
  const body = await readBytes(request, maxImageSize + 65536);
  let form;
  try {
    form = await new Response(body, {headers: {"Content-Type": contentType}}).formData();
  } catch {
    throw new HttpError(400, "The image upload could not be read.");
  }
  const image = form.get("image");
  if (!image || typeof image.arrayBuffer !== "function" || image.size === 0 || image.size > maxImageSize) {
    throw new HttpError(400, "Choose an image under 8 MB.");
  }
  const validator = Object.hasOwn(images, image.type) ? images[image.type] : undefined;
  const bytes = new Uint8Array(await image.arrayBuffer());
  if (!validator || !validator(bytes)) throw new HttpError(415, "Use a PNG, JPG, WebP or GIF screenshot.");
  const id = crypto.randomUUID();
  await env.BUCKET.put("figures/" + id, bytes, {httpMetadata: {contentType: image.type}});
  return {url: "/media/" + id};
}

async function getImage(env, id, method) {
  if (!env.BUCKET) throw new HttpError(503, "Image storage is unavailable.");
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "Image not found.");
  const image = await env.BUCKET.get("figures/" + id);
  if (!image || !Object.hasOwn(images, image.httpMetadata?.contentType)) throw new HttpError(404, "Image not found.");
  return new Response(method === "HEAD" ? null : image.body, {
    headers: responseHeaders({
      "Content-Type": image.httpMetadata.contentType,
      "Content-Length": String(image.size),
      "Cache-Control": "private, max-age=300",
    }),
  });
}

export function createHandler({assets = {}, catalog = [], seedDocs = [], outline = "", pdfManifest = {}} = {}) {
  const papers = new Set(catalog.map((row) => row.id));
  const seeds = new Map(seedDocs.map((doc) => [
    doc.id, {id: doc.id, title: doc.title, html: doc.html || "", updatedAt: "", version: 0},
  ]));
  return async function handle(request, env = {}) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    try {
      if (path === "/health") return json(env.LOCAL_DEPLOYMENT?{ok:true,local:true}:env.INDEPENDENT_ACCESS?{ok:true,independent:true}:{ok:true});
      if (!path.startsWith("/api/") && !path.startsWith("/media/")) {
        if (method !== "GET" && method !== "HEAD") throw new HttpError(405, "Method not allowed.");
        const key = path === "/" ? "/index.html" : path;
        const asset = Object.hasOwn(assets, key) ? assets[key] : null;
        if (!asset) throw new HttpError(404, "Page not found.");
        return new Response(method === "HEAD" ? null : asset.body, {
          headers: responseHeaders({"Content-Type": asset.contentType}),
        });
      }
      verifyOrigin(request, url);
      const user = identity(request, env);
      if (!user) throw new HttpError(401, "Sign in with ChatGPT to open this research workspace.");
      if (!env.DB) throw new HttpError(503, "Workspace storage is unavailable.");
      const member = await findMember(env.DB, user, path === "/api/state");
      if (path === "/api/state" && method === "GET") {
        if (!member) return json({user: {...user, role: "guest"}, docs: [], notes: [], screens: {}, aiConfigured: false});
        return json(await listState(env, member, seeds));
      }
      if (path === "/api/join" && method === "POST") {
        if (member) return json({user: member});
        return json(await redeemInvite(env.DB, user, await readJson(request, 4096)));
      }
      authorize(member);
      if (path === "/api/catalog" && method === "GET") return json({papers: catalog, outline, referencePdfs:Object.entries(pdfManifest)
        .filter(([,entry])=>entry.role!=="archive candidate").map(([id,entry])=>({id,title:entry.title,pages:entry.pages}))});
      if (path === "/api/pdfs" && method === "GET") return json({ids:await paperIds(env.BUCKET)});
      if (path === "/api/pdf-import-manifest" && method === "GET") {
        authorize(member,"owner");
        return json({entries:Object.entries(pdfManifest).map(([id,entry])=>({id,sha256:entry.sha256,bytes:entry.bytes}))});
      }
      if (path.startsWith("/api/pdfs/")) {
        const id=path.slice("/api/pdfs/".length);
        if(!pdfId.test(id)||!papers.has(id)&&!Object.hasOwn(pdfManifest,id)) throw new HttpError(404,"Paper record not found.");
        if(method==="GET"||method==="HEAD")return await readPaper(request,env.BUCKET,id);
        if(method==="PUT") {
          authorize(member,"owner");
          return json(await savePaper(request,env.BUCKET,id,pdfManifest[id]),201);
        }
      }
      if (path.startsWith("/media/") && (method === "GET" || method === "HEAD")) {
        return await getImage(env, path.slice("/media/".length), method);
      }
      if (path === "/api/evidence" && method === "GET") return json(await listEvidence(env.DB));
      if (path === "/api/evidence" && method === "POST") {
        authorize(member, "write");
        return json(await saveEvidence(env.DB, await readJson(request, 128 * 1024), member, papers));
      }
      if (path === "/api/workshop" && method === "GET") {
        const rows=await env.DB.prepare("SELECT * FROM workspace_workshop ORDER BY updated_at DESC").all();
        return json({records: rows.results.map(workshopView)});
      }
      if (path === "/api/workshop" && method === "POST") {
        authorize(member,"write");
        return json(await saveWorkshop(env.DB,await readJson(request, 150 * 1024),member));
      }
      if (path === "/api/ai/config") {
        authorize(member, "owner");
        if (method === "POST" || method === "PUT") return json(await saveGroqSettings(env, await readJson(request, 4096)));
        if (method === "DELETE") return json(await clearGroqSettings(env));
      }
      if (path === "/api/ai/ask" && method === "POST") {
        authorize(member, "write");
        const data = await readJson(request, 100 * 1024);
        let doc;
        if (data.docId) {
          if (typeof data.docId !== "string" || !safeId.test(data.docId)) throw new HttpError(400, "Invalid manuscript ID.");
          const row = await env.DB.prepare("SELECT * FROM workspace_documents WHERE id = ?").bind(data.docId).first();
          doc = row ? docView(row) : seeds.get(data.docId);
          if (!doc) throw new HttpError(404, "Save the manuscript before asking Groq about it.");
        }
        return json(await askGroq(env, {member, data, catalog, outline, doc}));
      }
      if (path === "/api/invites" && method === "POST") {
        authorize(member, "owner");
        return json(await inviteUser(env.DB, await readJson(request, 4096)), 201);
      }
      authorize(member, "write");
      if (path === "/api/docs" && method === "POST") return json(await saveDocument(env.DB, await readJson(request), member));
      if (path === "/api/notes" && method === "POST") return json(await saveNote(env.DB, await readJson(request, 130 * 1024), member, papers));
      if (path === "/api/screen" && method === "POST") return json(await saveScreening(env.DB, await readJson(request, 12000), member, papers));
      if (path === "/api/images" && method === "POST") return json(await uploadImage(request, env), 201);
      if (path.startsWith("/api/notes/") && method === "DELETE") {
        return json(await removeNote(env.DB, path.slice("/api/notes/".length), await readJson(request, 4096)));
      }
      throw new HttpError(404, "This workspace route was not found.");
    } catch (error) {
      if (error instanceof HttpError) return json({error: error.message}, error.status);
      console.error("Workspace request failed", {method, path: path.split("/").slice(0, 3).join("/"), type: error?.name || "Error"});
      return json({error: "The workspace could not complete this request."}, 500);
    }
  };
}

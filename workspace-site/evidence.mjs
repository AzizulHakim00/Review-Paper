const evidenceFields = {
  studyDesign: 300, clinicalDomain: 300, dataset: 500, model: 500, federatedApproach: 800,
  privacy: 800, distillation: 800, clinicalRisk: 800, harmMitigation: 800, calibration: 800, metrics: 800,
  findings: 4000, limitations: 4000, researchQuestions: 800, sourcePage: 100, quotation: 6000,
};

function evidenceView(row) {
  return {
    id: row.id, paperId: row.paper_id, reviewer: row.reviewer,
    updatedAt: row.updated_at, version: row.version, body: JSON.parse(row.body),
  };
}

async function listEvidence(db) {
  const {results} = await db.prepare(`SELECT e.*, m.name AS reviewer FROM workspace_evidence e
    JOIN workspace_members m ON m.id = e.reviewer_id ORDER BY e.updated_at DESC`).all();
  return {entries: results.map(evidenceView)};
}

async function saveEvidence(db, data, member, paperIds) {
  const {id, version} = revisionInput(data);
  const {paperId, body: input} = data;
  if (!paperIds.has(paperId)) throw new HttpError(400, "Choose a catalog paper.");
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Add valid evidence fields.");
  }
  const body = {};
  for (const [key, limit] of Object.entries(evidenceFields)) {
    body[key] = stringValue(input[key], limit, key).trim();
  }
  body.verification = input.verification ?? "draft";
  if (!["draft", "verified"].includes(body.verification)) throw new HttpError(400, "Choose a verification status.");
  if (body.verification === "verified" && (!body.sourcePage || !(body.quotation || body.findings))) {
    throw new HttpError(400, "Verified evidence needs a source page and a quotation or finding.");
  }
  const serialized = JSON.stringify(body);
  const timestamp = new Date().toISOString();
  const statement = version === 0
    ? db.prepare(`INSERT INTO workspace_evidence (id, paper_id, body, reviewer_id, updated_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING RETURNING *`).bind(id, paperId, serialized, member.id, timestamp)
    : db.prepare(`UPDATE workspace_evidence SET paper_id = ?, body = ?, reviewer_id = ?, updated_at = ?,
      version = version + 1 WHERE id = ? AND version = ? RETURNING *`).bind(paperId, serialized, member.id, timestamp, id, version);
  const row = await statement.first();
  if (!row) throw new HttpError(409, "A teammate changed this entry. Reopen it before saving.");
  return evidenceView({...row, reviewer: member.name});
}

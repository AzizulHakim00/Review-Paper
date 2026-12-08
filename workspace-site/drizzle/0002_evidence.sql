CREATE TABLE workspace_evidence (
  id TEXT PRIMARY KEY NOT NULL,
  paper_id TEXT NOT NULL,
  body TEXT NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES workspace_members(id),
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE INDEX workspace_evidence_paper_idx ON workspace_evidence(paper_id);

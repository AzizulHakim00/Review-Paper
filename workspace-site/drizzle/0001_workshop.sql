CREATE TABLE workspace_workshop (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('search','figure','outline')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  author TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX workspace_workshop_kind_updated_idx ON workspace_workshop (kind, updated_at);

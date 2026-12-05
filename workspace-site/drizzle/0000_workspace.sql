CREATE TABLE workspace_members (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'reader')),
  joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE UNIQUE INDEX workspace_one_owner ON workspace_members(role) WHERE role = 'owner';
--> statement-breakpoint
CREATE TABLE workspace_invites (
  token_hash TEXT PRIMARY KEY NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('editor', 'reader')),
  expires_at INTEGER NOT NULL,
  redeemed_user TEXT
);
--> statement-breakpoint
CREATE TABLE workspace_documents (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  html TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE workspace_notes (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  paper_id TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX workspace_notes_recent ON workspace_notes(updated_at DESC);
--> statement-breakpoint
CREATE TABLE workspace_screening (
  paper_id TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'advance', 'exclude', 'uncertain')),
  reason TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE workspace_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE workspace_ai_hourly (
  scope TEXT NOT NULL,
  hour INTEGER NOT NULL,
  uses INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (scope, hour)
);

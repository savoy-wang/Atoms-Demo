ALTER TABLE projects ADD COLUMN pinned_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE projects ADD COLUMN title_custom INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE INDEX projects_owner_pinned ON projects(owner,pinned_at DESC,updated_at DESC);

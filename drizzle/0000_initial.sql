CREATE TABLE projects (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, current_version TEXT, lock_until INTEGER NOT NULL DEFAULT 0, generation_token TEXT, attempts INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE INDEX projects_owner ON projects(owner, updated_at);
--> statement-breakpoint
CREATE TABLE messages (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, role TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE versions (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, html TEXT NOT NULL, prompt TEXT NOT NULL, plan TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX versions_project ON versions(project_id, created_at);
--> statement-breakpoint
CREATE TABLE app_storage (project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(project_id,key));
--> statement-breakpoint
CREATE TABLE api_usage (key TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0);

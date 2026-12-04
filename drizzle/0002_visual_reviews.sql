CREATE TABLE visual_reviews (version_id TEXT PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, result_json TEXT NOT NULL, created_at INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX visual_reviews_project ON visual_reviews(project_id);

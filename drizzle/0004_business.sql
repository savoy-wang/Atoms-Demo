CREATE TABLE business_users (app_id TEXT NOT NULL,id TEXT NOT NULL,email TEXT NOT NULL,password_hash TEXT NOT NULL,salt TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(app_id,id),UNIQUE(app_id,email));
--> statement-breakpoint
CREATE TABLE business_sessions (token_hash TEXT PRIMARY KEY,app_id TEXT NOT NULL,user_id TEXT NOT NULL,expires_at INTEGER NOT NULL,FOREIGN KEY(app_id,user_id) REFERENCES business_users(app_id,id) ON DELETE CASCADE);
--> statement-breakpoint
CREATE TABLE business_orders (app_id TEXT NOT NULL,id TEXT NOT NULL,user_id TEXT NOT NULL,request_key TEXT NOT NULL,fingerprint TEXT NOT NULL,items_json TEXT NOT NULL,total_cents INTEGER NOT NULL CHECK(total_cents>0),currency TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(app_id,id),UNIQUE(app_id,user_id,request_key),FOREIGN KEY(app_id,user_id) REFERENCES business_users(app_id,id));
--> statement-breakpoint
CREATE TABLE business_inventory (app_id TEXT NOT NULL,product_id TEXT NOT NULL,remaining INTEGER NOT NULL CHECK(remaining>=0),PRIMARY KEY(app_id,product_id));
--> statement-breakpoint
CREATE TABLE business_rate_limits (key TEXT PRIMARY KEY,count INTEGER NOT NULL DEFAULT 0);

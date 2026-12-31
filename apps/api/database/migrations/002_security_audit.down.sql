DROP INDEX IF EXISTS idx_admin_audit_log_actor_id;
DROP INDEX IF EXISTS idx_admin_audit_log_created_at;
DROP TABLE IF EXISTS admin_audit_log;
ALTER TABLE users DROP COLUMN IF EXISTS token_version;

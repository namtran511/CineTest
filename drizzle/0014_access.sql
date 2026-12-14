ALTER TABLE users ADD COLUMN duties TEXT NOT NULL DEFAULT '["sales","gate","food"]';
CREATE TRIGGER duty_history AFTER UPDATE OF duties ON users WHEN OLD.duties!=NEW.duties BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'update','users',NEW.id,json_object('duties',json(OLD.duties)),json_object('duties',json(NEW.duties)),reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM audit_context WHERE id=1;
END;
CREATE TABLE reset_codes(email TEXT PRIMARY KEY,id TEXT UNIQUE NOT NULL,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,digest TEXT NOT NULL,created INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0);
CREATE TRIGGER reset_invalid AFTER UPDATE OF email,password_hash,deleted_at,role ON users BEGIN
 DELETE FROM reset_codes WHERE user_id=NEW.id;
END;

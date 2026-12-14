CREATE TABLE past_screenings(showtime_id TEXT PRIMARY KEY REFERENCES showtimes(id) ON DELETE CASCADE, duration INTEGER NOT NULL);
CREATE TRIGGER preserve_duration BEFORE UPDATE OF duration ON movies WHEN NEW.duration!=OLD.duration BEGIN
 INSERT OR IGNORE INTO past_screenings SELECT id,OLD.duration FROM showtimes WHERE movie_id=OLD.id AND julianday(start_time)<=julianday('now');
END;

DROP VIEW live_screenings;
CREATE VIEW live_screenings AS
 SELECT s.*,coalesce(p.duration,m.duration) duration,m.age_rating FROM showtimes s JOIN movies m ON m.id=s.movie_id
 LEFT JOIN past_screenings p ON p.showtime_id=s.id
 WHERE NOT EXISTS (SELECT 1 FROM metadata WHERE key='cancelled-showtime:'||s.id);
CREATE TRIGGER block_after_delivery BEFORE UPDATE OF status ON bookings
WHEN NEW.status='cancelled' AND OLD.delivered_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM metadata WHERE key='cancelled-showtime:'||OLD.showtime_id)
BEGIN SELECT RAISE(ABORT,'cinema_busy'); END;

CREATE TRIGGER operations_room_blocks_insert AFTER insert ON room_blocks BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'insert','room_blocks',NEW.id,NULL,json_object('seat',NEW.seat,'room_id',NEW.room_id,'reason',NEW.reason),reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM audit_context WHERE id=1;
END;

CREATE TRIGGER operations_room_blocks_delete AFTER delete ON room_blocks BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'delete','room_blocks',OLD.id,json_object('seat',OLD.seat,'room_id',OLD.room_id,'reason',OLD.reason),NULL,reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM audit_context WHERE id=1;
END;

CREATE TRIGGER operations_cash_closures_insert AFTER insert ON cash_closures BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'insert','cash_closures',NEW.id,NULL,json_object('seller_id',NEW.seller_id,'expected',NEW.expected,'counted',NEW.counted,'note',NEW.note,'orders',NEW.orders),reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM audit_context WHERE id=1;
END;

CREATE TRIGGER operations_payment_resolutions_insert AFTER insert ON payment_resolutions BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'insert','payment_resolutions',NEW.transaction_id,NULL,json_object('note',NEW.note,'resolved_at',NEW.resolved_at),reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM audit_context WHERE id=1;
END;

CREATE TRIGGER operations_bookings_update AFTER update OF delivered_at,compensation ON bookings BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'update','bookings',NEW.id,json_object('compensation',OLD.compensation,'delivered_by',OLD.delivered_by,'delivered_at',OLD.delivered_at,'receipt_ref',OLD.receipt_ref),json_object('compensation',NEW.compensation,'delivered_by',NEW.delivered_by,'delivered_at',NEW.delivered_at,'receipt_ref',NEW.receipt_ref),reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM audit_context WHERE id=1;
END;

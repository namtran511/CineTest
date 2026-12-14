ALTER TABLE actions ADD COLUMN fingerprint TEXT;
ALTER TABLE bookings ADD COLUMN unmapped_stock INTEGER;
CREATE TRIGGER flag_unmapped AFTER INSERT ON bookings WHEN json_array_length(NEW.combos)>0 BEGIN
 UPDATE bookings SET unmapped_stock=EXISTS(SELECT 1 FROM json_each(NEW.combos) j WHERE NOT EXISTS(SELECT 1 FROM recipes WHERE combo=json_extract(j.value,'$.id'))) WHERE id=NEW.id;
END;
CREATE TRIGGER shift_open BEFORE INSERT ON till WHEN NEW.kind='opening' BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE EXISTS(SELECT 1 FROM bookings WHERE seller_id=NEW.worker AND shift_id IS NULL AND payment_method='cash' AND paid_at IS NOT NULL AND total>0)
 OR EXISTS(SELECT 1 FROM till WHERE worker=NEW.worker AND closure IS NULL);
END;
CREATE TRIGGER gift_stock BEFORE INSERT ON membership_rewards WHEN NEW.type='combo' BEGIN
 SELECT RAISE(ABORT,'insufficient_stock') WHERE EXISTS(SELECT 1 FROM recipes r JOIN inventory i ON i.id=r.item WHERE r.combo='gift:popcorn' AND r.qty>i.quantity-i.reserved);
END;
CREATE TRIGGER swap_hold_sale BEFORE INSERT ON bookings WHEN NEW.seat_hold_token IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE EXISTS(SELECT 1 FROM swaps WHERE id=NEW.seat_hold_token);
END;
CREATE TRIGGER swap_hold_change BEFORE INSERT ON seat_holds WHEN EXISTS(SELECT 1 FROM swaps WHERE id=NEW.hold_token AND state='held') BEGIN
 SELECT RAISE(ABORT,'cinema_busy');
END;
CREATE TRIGGER price_history AFTER UPDATE OF value ON metadata WHEN NEW.key IN ('tariff','policy') BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'update','settings',NEW.key,OLD.value,NEW.value,reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM audit_context WHERE id=1;
END;
CREATE TRIGGER refund_history AFTER UPDATE ON refunds BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'update','refunds',NEW.id,json_object('state',OLD.state),json_object('state',NEW.state,'booking',NEW.booking,'amount',NEW.amount,'method',NEW.method),reason,operation,strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM audit_context WHERE id=1;
END;

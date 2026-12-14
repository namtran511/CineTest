CREATE INDEX allocation_stamp ON allocations(state,stamp);
CREATE INDEX swap_booking ON swaps(booking,state);
CREATE INDEX refund_booking ON refunds(booking,state);
CREATE INDEX swap_deadline ON swaps(state,deadline);
CREATE INDEX till_open ON till(worker,closure);
CREATE INDEX admission_time ON admissions(entered);
CREATE INDEX roster_time ON roster(worker,start,finish);
CREATE INDEX paid_window ON bookings(paid_at);
CREATE INDEX refund_paid ON refunds(paid);
CREATE INDEX expense_date ON expenses(stamp);
CREATE TABLE signoffs(closure TEXT PRIMARY KEY REFERENCES cash_closures(id),actor TEXT NOT NULL,stamp TEXT NOT NULL,note TEXT NOT NULL);
CREATE TRIGGER verify_refund BEFORE INSERT ON refunds WHEN NEW.kind='full' BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE NOT EXISTS(SELECT 1 FROM bookings WHERE id=NEW.booking AND paid_at IS NOT NULL AND total=NEW.amount AND compensation='none' AND refund_status='none' AND status='paid');
END;
CREATE TRIGGER exchange_receipt AFTER UPDATE OF state ON swaps WHEN NEW.state='done' AND NEW.delta>0 BEGIN
 UPDATE payment_events SET outcome='exchange_paid',booking_id=NEW.booking WHERE transaction_id=NEW.transfer AND outcome='exchange_received'
 AND code=NEW.new_code AND amount=NEW.delta AND NOT EXISTS(SELECT 1 FROM payment_resolutions WHERE transaction_id=NEW.transfer);
 SELECT RAISE(ABORT,'cinema_busy') WHERE changes()!=1;
END;
CREATE TRIGGER swap_expired AFTER UPDATE OF state ON swaps WHEN OLD.state='held' AND NEW.state IN('expired','void') BEGIN
 DELETE FROM seat_hold_sessions WHERE id=NEW.id;
 UPDATE payment_events SET outcome='late_payment' WHERE code=NEW.new_code AND outcome='exchange_received';
END;
CREATE TRIGGER swap_guard BEFORE INSERT ON swaps BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE NEW.deadline<=unixepoch()*1000 OR NOT EXISTS(SELECT 1 FROM seat_hold_sessions WHERE id=NEW.id AND user_id=NEW.actor AND showtime_id=NEW.show AND expires_at>=NEW.deadline)
 OR EXISTS(SELECT 1 FROM json_each(NEW.seats) j WHERE NOT EXISTS(SELECT 1 FROM seat_holds WHERE hold_token=NEW.id AND seat=j.value))
 OR EXISTS(SELECT 1 FROM bookings WHERE code=NEW.new_code);
END;
CREATE TRIGGER avoid_swap_code BEFORE INSERT ON bookings WHEN EXISTS(SELECT 1 FROM swaps WHERE new_code=NEW.code OR old_code=NEW.code) BEGIN
 SELECT RAISE(ABORT,'cinema_busy');
END;
CREATE TRIGGER preserve_swap_origin BEFORE UPDATE OF start_time,room_id,price,movie_id,format ON showtimes WHEN EXISTS(SELECT 1 FROM swaps WHERE old_show=OLD.id AND state='done') BEGIN
 SELECT RAISE(ABORT,'cinema_busy');
END;
CREATE TRIGGER protect_swap_origin BEFORE DELETE ON showtimes WHEN EXISTS(SELECT 1 FROM swaps WHERE old_show=OLD.id AND state='done') BEGIN
 SELECT RAISE(ABORT,'cinema_busy');
END;
CREATE TRIGGER credential_change AFTER UPDATE OF password_hash ON users WHEN OLD.password_hash!=NEW.password_hash BEGIN
 DELETE FROM sessions WHERE user_id=NEW.id;
END;
CREATE TRIGGER gate_history AFTER UPDATE OF entered ON admissions BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'update','admissions',NEW.booking,NULL,json_object('seat',NEW.seat,'entered',NEW.entered),reason,operation,NEW.entered FROM audit_context WHERE id=1;
END;

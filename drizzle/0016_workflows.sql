CREATE TABLE actions(id TEXT PRIMARY KEY,actor TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,reason TEXT NOT NULL,stamp TEXT NOT NULL);
CREATE TRIGGER log_action AFTER INSERT ON actions BEGIN
 INSERT INTO audit_logs(request_id,actor_id,actor_name,actor_role,action,entity,entity_id,before_json,after_json,reason,operation,created_at)
 SELECT request_id,actor_id,actor_name,actor_role,'insert','actions',NEW.id,NULL,json_object('kind',NEW.kind,'target',NEW.target),NEW.reason,operation,NEW.stamp FROM audit_context WHERE id=1;
END;
CREATE TABLE roster(id TEXT PRIMARY KEY,worker TEXT NOT NULL REFERENCES users(id),duty TEXT NOT NULL,start TEXT NOT NULL,finish TEXT NOT NULL,substitute TEXT, CHECK(finish>start));
CREATE TRIGGER roster_start BEFORE INSERT ON roster BEGIN
 SELECT RAISE(ABORT,'shift_overlap') WHERE EXISTS(SELECT 1 FROM roster WHERE worker=NEW.worker AND start<NEW.finish AND finish>NEW.start);
END;
CREATE TRIGGER roster_change BEFORE UPDATE OF worker ON roster BEGIN
 SELECT RAISE(ABORT,'shift_overlap') WHERE EXISTS(SELECT 1 FROM roster WHERE id!=NEW.id AND worker=NEW.worker AND start<NEW.finish AND finish>NEW.start);
END;
CREATE TABLE till(id TEXT PRIMARY KEY,worker TEXT NOT NULL,kind TEXT NOT NULL,amount INTEGER NOT NULL,stamp TEXT NOT NULL,closure TEXT,plan TEXT UNIQUE);
CREATE UNIQUE INDEX open_till ON till(worker) WHERE kind='opening' AND closure IS NULL;
CREATE TABLE expenses(id TEXT PRIMARY KEY,category TEXT NOT NULL,amount INTEGER NOT NULL,source TEXT NOT NULL,document TEXT UNIQUE NOT NULL,author TEXT NOT NULL,approved TEXT,stamp TEXT NOT NULL,original TEXT UNIQUE REFERENCES expenses(id));
CREATE TABLE refunds(id TEXT PRIMARY KEY,booking TEXT NOT NULL REFERENCES bookings(id),amount INTEGER NOT NULL CHECK(amount>0),kind TEXT NOT NULL,state TEXT NOT NULL,author TEXT NOT NULL,approved TEXT,method TEXT,document TEXT UNIQUE,created TEXT NOT NULL,paid TEXT);
CREATE UNIQUE INDEX one_refund ON refunds(booking) WHERE kind='full' AND state!='rejected';
CREATE TABLE swaps(id TEXT PRIMARY KEY,booking TEXT NOT NULL REFERENCES bookings(id),actor TEXT NOT NULL,old_code TEXT NOT NULL,old_seats TEXT NOT NULL,old_show TEXT NOT NULL,old_lines TEXT,old_total INTEGER NOT NULL,new_code TEXT UNIQUE NOT NULL,seats TEXT NOT NULL,show TEXT NOT NULL,lines TEXT NOT NULL,delta INTEGER NOT NULL,fee INTEGER NOT NULL,deadline INTEGER NOT NULL,state TEXT NOT NULL,completed TEXT,transfer TEXT UNIQUE);
CREATE UNIQUE INDEX one_swap ON swaps(booking) WHERE state='held';
CREATE TABLE prints(id TEXT PRIMARY KEY,booking TEXT NOT NULL,code TEXT NOT NULL,part TEXT NOT NULL,actor TEXT NOT NULL,stamp TEXT NOT NULL,reprint INTEGER NOT NULL);
CREATE UNIQUE INDEX first_print ON prints(code,part) WHERE reprint=0;
CREATE TABLE batches(id TEXT NOT NULL,show TEXT PRIMARY KEY REFERENCES showtimes(id) ON DELETE CASCADE);
CREATE VIEW drawer AS SELECT u.id,
 (SELECT count(*) FROM bookings WHERE seller_id=u.id AND payment_method='cash' AND paid_at IS NOT NULL AND shift_id IS NULL AND total>0) orders,
 (SELECT coalesce(sum(coalesce((SELECT old_total FROM swaps WHERE booking=b.id AND state='done' ORDER BY completed LIMIT 1),total)),0) FROM bookings b WHERE seller_id=u.id AND payment_method='cash' AND paid_at IS NOT NULL AND shift_id IS NULL)
 + (SELECT coalesce(sum(amount),0) FROM till WHERE worker=u.id AND closure IS NULL) expected,
 (SELECT count(*) FROM till WHERE worker=u.id AND closure IS NULL) moves FROM users u;
CREATE TRIGGER mark_till AFTER INSERT ON cash_closures BEGIN
 UPDATE till SET closure=NEW.id WHERE worker=NEW.seller_id AND closure IS NULL;
END;
CREATE TRIGGER lock_admission BEFORE UPDATE ON admissions BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE EXISTS(SELECT 1 FROM swaps WHERE booking=NEW.booking AND state='held' AND deadline>unixepoch()*1000)
 OR EXISTS(SELECT 1 FROM refunds WHERE booking=NEW.booking AND kind='full' AND state='requested');
END;
CREATE TRIGGER lock_booking BEFORE UPDATE OF delivered_at,status ON bookings WHEN OLD.status='paid' AND (NEW.status='cancelled' OR NEW.delivered_at IS NOT NULL)
 AND EXISTS(SELECT 1 FROM live_screenings WHERE id=OLD.showtime_id) BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE EXISTS(SELECT 1 FROM swaps WHERE booking=OLD.id AND state='held' AND deadline>unixepoch()*1000)
 OR EXISTS(SELECT 1 FROM refunds WHERE booking=OLD.id AND kind='full' AND state='requested');
END;
CREATE TRIGGER invalidate_requests AFTER UPDATE OF status ON bookings WHEN NEW.status='cancelled' BEGIN
 DELETE FROM seat_hold_sessions WHERE id IN (SELECT id FROM swaps WHERE booking=NEW.id AND state='held');
 UPDATE swaps SET state='void' WHERE booking=NEW.id AND state='held';
 UPDATE refunds SET state='rejected' WHERE booking=NEW.id AND state='requested' AND kind='full';
END;
CREATE TRIGGER approve_refund AFTER UPDATE OF state ON refunds WHEN NEW.kind='full' AND NEW.state='due' AND OLD.state='requested' BEGIN
 UPDATE bookings SET status='cancelled',compensation='money' WHERE id=NEW.booking AND total=NEW.amount AND status='paid' AND delivered_at IS NULL AND discount_amount=0
 AND EXISTS(SELECT 1 FROM live_screenings WHERE id=bookings.showtime_id AND julianday(start_time)>=julianday('now','+30 minutes'));
 SELECT RAISE(ABORT,'cinema_busy') WHERE changes()!=1;
 DELETE FROM booked_seats WHERE booking_id=NEW.booking;
 UPDATE email_outbox SET data=json_set(data,'$.money',1) WHERE id='cancel:'||NEW.booking;
END;
CREATE TRIGGER refund_cash AFTER UPDATE OF state ON refunds WHEN NEW.state='paid' AND NEW.method='cash' BEGIN
 INSERT INTO till(id,worker,kind,amount,stamp) VALUES(NEW.id,(SELECT actor_id FROM audit_context WHERE id=1),'refund',-NEW.amount,NEW.paid);
END;
CREATE TRIGGER complete_swap AFTER UPDATE OF state ON swaps WHEN NEW.state='done' AND OLD.state='held' BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE NEW.deadline<=unixepoch()*1000 OR NOT EXISTS(SELECT 1 FROM live_screenings WHERE id=NEW.show AND age_rating!='C' AND julianday(start_time)>julianday('now','+10 minutes'))
 OR NOT EXISTS(SELECT 1 FROM live_screenings WHERE id=NEW.old_show)
 OR EXISTS(SELECT 1 FROM admissions WHERE booking=NEW.booking AND entered IS NOT NULL)
 OR EXISTS(SELECT 1 FROM refunds WHERE booking=NEW.booking AND state='requested');
 UPDATE seat_hold_sessions SET user_id=(SELECT coalesce(seller_id,user_id) FROM bookings WHERE id=NEW.booking) WHERE id=NEW.id AND expires_at>unixepoch()*1000;
 SELECT RAISE(ABORT,'cinema_busy') WHERE changes()!=1;
 UPDATE bookings SET showtime_id=NEW.show,seats=NEW.seats,code=NEW.new_code,lines=NEW.lines,total=total+NEW.delta,seat_hold_token=NEW.id
 WHERE id=NEW.booking AND code=NEW.old_code AND status='paid' AND delivered_at IS NULL AND total=NEW.old_total;
 SELECT RAISE(ABORT,'cinema_busy') WHERE changes()!=1;
 DELETE FROM booked_seats WHERE booking_id=NEW.booking;
 DELETE FROM admissions WHERE booking=NEW.booking;
 INSERT INTO booked_seats(id,booking_id,showtime_id,seat) SELECT hex(randomblob(16)),NEW.booking,NEW.show,value FROM json_each(NEW.seats);
 INSERT INTO admissions SELECT hex(randomblob(10)),NEW.booking,value,NULL,NULL FROM json_each(NEW.seats);
 DELETE FROM seat_hold_sessions WHERE id=NEW.id;
 INSERT INTO refunds(id,booking,amount,kind,state,author,created) SELECT NEW.id,NEW.booking,-NEW.delta,'difference','requested',NEW.actor,NEW.completed WHERE NEW.delta<0;
END;

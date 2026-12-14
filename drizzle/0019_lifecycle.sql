-- Additive upgrade. Never infer the value of a historic ticket from today's price.
ALTER TABLE membership_rewards ADD COLUMN face_value INTEGER CHECK(face_value>0);
ALTER TABLE membership_rewards ADD COLUMN valid_until TEXT;
ALTER TABLE bookings ADD COLUMN finished TEXT;
ALTER TABLE bookings ADD COLUMN food_state TEXT NOT NULL DEFAULT 'waiting';
ALTER TABLE bookings ADD COLUMN released_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN promo_id TEXT;
ALTER TABLE promotions ADD COLUMN starts TEXT NOT NULL DEFAULT '';
ALTER TABLE promotions ADD COLUMN ends TEXT NOT NULL DEFAULT '';
ALTER TABLE promotions ADD COLUMN quota INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD COLUMN per_member INTEGER NOT NULL DEFAULT 0;
ALTER TABLE promotions ADD COLUMN ceiling INTEGER NOT NULL DEFAULT 0;
CREATE INDEX promo_usage ON bookings(promo_id,user_id,status) WHERE promo_id IS NOT NULL;
CREATE TRIGGER promo_guard BEFORE INSERT ON bookings WHEN NEW.promo_id IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'promo_invalid') WHERE NOT EXISTS(
 SELECT 1 FROM promotions p WHERE p.id=NEW.promo_id AND active=1
 AND starts<=date('now','+7 hours') AND (ends='' OR ends>=date('now','+7 hours'))
 AND NEW.total+NEW.discount_amount>=min_total
 AND NEW.discount_amount=min(iif(ceiling>0,ceiling,NEW.total+NEW.discount_amount),
  NEW.total+NEW.discount_amount-round((NEW.total+NEW.discount_amount)*(100-discount_percent)/100.0))
 AND (quota=0 OR quota>(SELECT count(*) FROM bookings WHERE promo_id=p.id AND status IN('paid','checked_in','pending')))
 AND (per_member=0 OR (NEW.seller_id IS NOT NEW.user_id AND per_member>(SELECT count(*) FROM bookings WHERE promo_id=p.id AND user_id=NEW.user_id AND status IN('paid','checked_in','pending')))));
END;
CREATE TRIGGER claim_valid BEFORE INSERT ON membership_reward_claims BEGIN
 SELECT RAISE(ABORT,'reward_invalid') WHERE NOT EXISTS(
 SELECT 1 FROM membership_rewards r JOIN bookings b ON b.user_id=r.user_id WHERE r.id=NEW.reward_id AND b.id=NEW.booking_id AND r.status='available' AND r.type='ticket' AND (r.valid_until IS NULL OR julianday(r.valid_until)>julianday('now')));
END;
DROP INDEX one_refund;
CREATE UNIQUE INDEX one_refund ON refunds(booking) WHERE kind='full' AND state NOT IN ('withdrawn','expired','rejected');
CREATE INDEX pending_reviews ON refunds(state,kind,booking);
CREATE VIEW overdue_reviews AS SELECT r.id FROM refunds r JOIN bookings b ON b.id=r.booking JOIN showtimes s ON s.id=b.showtime_id
 WHERE r.state='requested' AND r.kind='full' AND julianday(s.start_time)<julianday('now','+30 minutes');
DROP TRIGGER admission_guard;
CREATE TRIGGER admission_guard BEFORE UPDATE OF entered ON admissions BEGIN
 SELECT RAISE(ABORT,'gate_closed') WHERE OLD.entered IS NOT NULL OR NOT EXISTS(
 SELECT 1 FROM bookings b JOIN live_screenings s ON b.showtime_id=s.id WHERE b.id=NEW.booking AND b.status='paid' AND b.finished IS NULL AND s.age_rating!='C'
 AND (julianday(s.start_time)-julianday('now'))*86400 BETWEEN -1800 AND 1800
 AND julianday(s.start_time)+s.duration/1440.0>julianday('now'));
END;
CREATE TRIGGER delivery_window BEFORE UPDATE OF delivered_at,food_state ON bookings
 WHEN (NEW.delivered_at IS NOT NULL AND OLD.delivered_at IS NULL) OR (NEW.food_state IN ('preparing','ready') AND NEW.food_state!=OLD.food_state) BEGIN
 SELECT RAISE(ABORT,'food_closed') WHERE OLD.finished IS NOT NULL OR OLD.status NOT IN ('paid','checked_in') OR NOT EXISTS(
 SELECT 1 FROM live_screenings WHERE id=NEW.showtime_id AND julianday(start_time)+duration/1440.0>julianday('now'));
END;
CREATE TRIGGER food_busy BEFORE UPDATE OF food_state ON bookings WHEN NEW.food_state IN ('preparing','ready') BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE EXISTS(SELECT 1 FROM refunds WHERE booking=NEW.id AND state='requested' AND kind='full')
 OR EXISTS(SELECT 1 FROM swaps WHERE booking=NEW.id AND state='held');
END;
CREATE TRIGGER prepared_cancel AFTER UPDATE OF status ON bookings WHEN NEW.status='cancelled' AND OLD.food_state IN ('preparing','ready') AND OLD.delivered_at IS NULL BEGIN
 UPDATE allocations SET state='issued',stamp=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE source=NEW.id AND state='held';
 UPDATE bookings SET food_state='waste' WHERE id=NEW.id;
END;
DROP TRIGGER issue_order;
CREATE TRIGGER issue_order AFTER UPDATE OF delivered_at,status ON bookings BEGIN
 UPDATE allocations SET state=iif(NEW.delivered_at IS NOT NULL,'issued','released'),stamp=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE source=NEW.id AND state='held' AND (NEW.delivered_at IS NOT NULL OR (NEW.status IN ('expired','cancelled') AND OLD.food_state='waiting'));
END;
CREATE INDEX unfinished_sales ON bookings(showtime_id,status) WHERE finished IS NULL;
-- Do not retrospectively award points to historical orders on upgrade.
UPDATE bookings SET finished='legacy' WHERE status IN ('paid','checked_in') AND id NOT IN
 (SELECT source FROM allocations WHERE state='held') AND showtime_id IN
 (SELECT id FROM live_screenings WHERE julianday(start_time)+duration/1440.0<=julianday('now'));
CREATE VIEW due_screenings AS SELECT b.id FROM bookings b JOIN live_screenings s ON b.showtime_id=s.id
 WHERE b.finished IS NULL AND b.status IN ('paid','checked_in') AND julianday(s.start_time)+s.duration/1440.0<=julianday('now');
CREATE TRIGGER finish_sale AFTER UPDATE OF finished ON bookings WHEN OLD.finished IS NULL AND NEW.finished IS NOT NULL BEGIN
 UPDATE allocations SET state=iif(NEW.food_state IN('preparing','ready'),'issued','released'),stamp=NEW.finished WHERE source=NEW.id AND state='held';
 UPDATE bookings SET food_state=iif(food_state IN ('preparing','ready'),'waste','unclaimed')
 WHERE id=NEW.id AND delivered_at IS NULL AND json_array_length(combos)>0;
 -- Only groups with a real entry qualify. Unused admissions stay unscanned.
 INSERT INTO membership_transactions(id,user_id,delta,description,event_key,booking_id,created_at)
 SELECT 'finish:'||NEW.id,NEW.user_id,CAST(NEW.total/10000 AS INTEGER),'Tích điểm cuối suất '||NEW.code,'earn:'||NEW.id,NEW.id,NEW.finished
 WHERE NEW.status='paid' AND NEW.total>=10000 AND EXISTS(SELECT 1 FROM admissions WHERE booking=NEW.id AND entered IS NOT NULL)
 AND EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND role='user' AND deleted_at IS NULL);
 UPDATE users SET points=points+CAST(NEW.total/10000 AS INTEGER),lifetime_points=lifetime_points+CAST(NEW.total/10000 AS INTEGER)
 WHERE id=NEW.user_id AND changes()=1;
 UPDATE bookings SET status='checked_in',points_earned=coalesce((SELECT delta FROM membership_transactions WHERE id='finish:'||NEW.id),0)
 WHERE id=NEW.id AND status='paid' AND EXISTS(SELECT 1 FROM admissions WHERE booking=NEW.id AND entered IS NOT NULL);
END;
CREATE TABLE seat_returns(id TEXT PRIMARY KEY,booking TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,code TEXT NOT NULL,seat TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),stamp TEXT NOT NULL,UNIQUE(booking,seat));
CREATE TRIGGER combo_due AFTER UPDATE OF status ON bookings
WHEN NEW.status='cancelled' AND OLD.status IN ('paid','checked_in') AND NEW.compensation IN ('tickets','counter') AND NEW.delivered_at IS NULL BEGIN
 INSERT INTO refunds(id,booking,amount,kind,state,author,created)
 SELECT 'food:'||NEW.id,NEW.id,sum(json_extract(value,'$.amount')-coalesce(json_extract(value,'$.discount'),0)),'combo','requested',NEW.user_id,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM json_each(NEW.lines) WHERE json_extract(value,'$.combo') IS NOT NULL HAVING sum(json_extract(value,'$.amount')-coalesce(json_extract(value,'$.discount'),0))>0;
END;
CREATE TRIGGER swap_notice AFTER UPDATE OF code ON bookings WHEN OLD.code!=NEW.code BEGIN
 INSERT OR IGNORE INTO email_outbox(id,user_id,recipient,kind,source_id,data,created_at)
 SELECT 'change:'||NEW.code,u.id,u.email,'booking',NEW.id,json_object('changed',1,'name',u.name,'code',NEW.code,'movie',m.title,'room',r.name,'startTime',s.start_time,'seats',json(NEW.seats),'total',NEW.total,'paymentProvider',NEW.payment_provider),unixepoch()*1000
 FROM users u JOIN showtimes s ON s.id=NEW.showtime_id JOIN movies m ON m.id=s.movie_id JOIN rooms r ON r.id=s.room_id
 WHERE u.id=NEW.user_id AND u.role='user' AND u.deleted_at IS NULL AND u.email_verified_at IS NOT NULL;
END;

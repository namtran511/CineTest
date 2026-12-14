ALTER TABLE bookings ADD COLUMN lines TEXT;
ALTER TABLE bookings ADD COLUMN tariff TEXT;
CREATE TRIGGER price_guard BEFORE INSERT ON bookings WHEN NEW.lines IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'cinema_unavailable') WHERE NEW.tariff IS NOT (SELECT json_extract(value,'$.id') FROM metadata WHERE key='tariff')
 OR NEW.total!=(SELECT sum(json_extract(value,'$.amount')-json_extract(value,'$.discount')) FROM json_each(NEW.lines));
END;
CREATE TABLE admissions(id TEXT PRIMARY KEY,booking TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,seat TEXT NOT NULL,entered TEXT,agent TEXT,UNIQUE(booking,seat));
INSERT INTO admissions SELECT upper(hex(randomblob(10))),b.id,j.value,iif(b.status='checked_in','legacy',NULL),NULL FROM bookings b,json_each(b.seats) j;
CREATE TRIGGER issue_tickets AFTER INSERT ON bookings BEGIN
 INSERT INTO admissions SELECT upper(hex(randomblob(10))),NEW.id,value,iif(NEW.status='checked_in','legacy',NULL),NULL FROM json_each(NEW.seats);
END;
CREATE TRIGGER admission_guard BEFORE UPDATE OF entered ON admissions BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE OLD.entered IS NOT NULL OR NOT EXISTS(
 SELECT 1 FROM bookings b JOIN live_screenings s ON b.showtime_id=s.id WHERE b.id=NEW.booking AND b.status='paid' AND s.age_rating!='C'
 AND round((julianday(s.start_time)-julianday('now'))*86400) BETWEEN -10800 AND 7200);
END;
CREATE TRIGGER partial_guard BEFORE UPDATE OF status ON bookings WHEN NEW.status='cancelled' AND EXISTS(SELECT 1 FROM admissions WHERE booking=NEW.id AND entered IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM metadata WHERE key='cancelled-showtime:'||OLD.showtime_id)
 BEGIN SELECT RAISE(ABORT,'cinema_busy'); END;
CREATE TABLE inventory(id TEXT PRIMARY KEY,unit TEXT NOT NULL,cost INTEGER,minimum INTEGER NOT NULL,quantity INTEGER NOT NULL DEFAULT 0,reserved INTEGER NOT NULL DEFAULT 0,CHECK(quantity>=reserved AND reserved>=0));
CREATE TABLE recipes(combo TEXT NOT NULL,item TEXT NOT NULL REFERENCES inventory(id),qty INTEGER NOT NULL CHECK(qty>0),PRIMARY KEY(combo,item));
CREATE TABLE movements(id TEXT PRIMARY KEY,item TEXT NOT NULL REFERENCES inventory(id),qty INTEGER NOT NULL,kind TEXT NOT NULL,reason TEXT NOT NULL,actor TEXT NOT NULL,stamp TEXT NOT NULL);
CREATE TRIGGER move_stock AFTER INSERT ON movements BEGIN
 UPDATE inventory SET quantity=quantity+NEW.qty WHERE id=NEW.item;
END;
CREATE TABLE allocations(source TEXT NOT NULL,item TEXT NOT NULL REFERENCES inventory(id),qty INTEGER NOT NULL,cost INTEGER,state TEXT NOT NULL,stamp TEXT,PRIMARY KEY(source,item));
CREATE TRIGGER reserve_stock AFTER INSERT ON allocations BEGIN
 UPDATE inventory SET reserved=reserved+NEW.qty WHERE id=NEW.item;
END;
CREATE TRIGGER use_stock AFTER UPDATE OF state ON allocations WHEN OLD.state='held' BEGIN
 UPDATE inventory SET reserved=reserved-NEW.qty,quantity=quantity-iif(NEW.state='issued',NEW.qty,0) WHERE id=NEW.item;
END;
CREATE TRIGGER reserve_order AFTER INSERT ON bookings WHEN NEW.status IN ('paid','pending') BEGIN
 INSERT INTO allocations SELECT NEW.id,item,sum(r.qty*json_extract(j.value,'$.qty')),i.cost,'held',NULL FROM json_each(NEW.combos) j JOIN recipes r ON r.combo=json_extract(j.value,'$.id') JOIN inventory i ON i.id=r.item GROUP BY item;
END;
CREATE TRIGGER issue_order AFTER UPDATE OF delivered_at,status ON bookings BEGIN
 UPDATE allocations SET state=iif(NEW.delivered_at IS NOT NULL,'issued','released'),stamp=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE source=NEW.id AND state='held' AND (NEW.delivered_at IS NOT NULL OR NEW.status IN ('expired','cancelled'));
END;
CREATE TRIGGER issue_gift AFTER UPDATE OF status ON membership_rewards WHEN NEW.type='combo' AND NEW.status='fulfilled' AND OLD.status='available' BEGIN
 INSERT INTO allocations SELECT 'gift:'||NEW.id,item,r.qty,i.cost,'held',NULL FROM recipes r JOIN inventory i ON i.id=r.item WHERE combo='gift:popcorn';
 UPDATE allocations SET state='issued',stamp=NEW.fulfilled_at WHERE source='gift:'||NEW.id;
END;

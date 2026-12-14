-- Preserve the buyer independently of the cashier who held the seats.
ALTER TABLE bookings ADD COLUMN seller_id TEXT REFERENCES users(id);
ALTER TABLE bookings ADD COLUMN compensation TEXT NOT NULL DEFAULT 'none';
ALTER TABLE bookings ADD COLUMN delivered_by TEXT REFERENCES users(id);
ALTER TABLE bookings ADD COLUMN delivered_at TEXT;
ALTER TABLE bookings ADD COLUMN receipt_ref TEXT;
ALTER TABLE bookings ADD COLUMN shift_id TEXT;
CREATE INDEX cash_open ON bookings(seller_id,shift_id,payment_method);
CREATE INDEX booking_time ON bookings(created_at,id);
CREATE INDEX screening_room ON showtimes(room_id,start_time);

CREATE TABLE room_blocks(
 id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id),
 seat TEXT NOT NULL,reason TEXT NOT NULL,actor TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL, UNIQUE(room_id,seat)
);
CREATE TABLE cash_closures(
 id TEXT PRIMARY KEY,seller_id TEXT NOT NULL REFERENCES users(id),expected INTEGER NOT NULL,
 counted INTEGER NOT NULL,orders INTEGER NOT NULL,note TEXT NOT NULL,closed_at TEXT NOT NULL
);
CREATE TABLE payment_resolutions(
 transaction_id TEXT PRIMARY KEY REFERENCES payment_events(transaction_id),
 actor TEXT NOT NULL REFERENCES users(id),note TEXT NOT NULL,resolved_at TEXT NOT NULL
);

CREATE VIEW live_screenings AS
 SELECT s.*,m.duration,m.age_rating FROM showtimes s JOIN movies m ON m.id=s.movie_id
 WHERE NOT EXISTS (SELECT 1 FROM metadata WHERE key='cancelled-showtime:'||s.id);

-- Compare integer milliseconds, allowing exactly 15 minutes between films.
CREATE VIEW screening_conflicts AS
 SELECT a.id AS first_id,b.id AS second_id FROM live_screenings a
 JOIN live_screenings b ON a.room_id=b.room_id AND a.id<>b.id
 WHERE round((julianday(b.start_time)-julianday(a.start_time))*86400000)
 BETWEEN -(b.duration+15)*60000+1 AND (a.duration+15)*60000-1;

CREATE TRIGGER schedule_insert AFTER INSERT ON showtimes BEGIN
 SELECT RAISE(ABORT,'cinema_schedule') WHERE EXISTS(SELECT 1 FROM screening_conflicts WHERE first_id=NEW.id)
 OR EXISTS(SELECT 1 FROM movies WHERE id=NEW.movie_id AND (age_rating='C' OR status!='now'))
 OR EXISTS(SELECT 1 FROM room_blocks WHERE room_id=NEW.room_id AND seat='*');
END;
CREATE TRIGGER schedule_update AFTER UPDATE ON showtimes BEGIN
 SELECT RAISE(ABORT,'cinema_schedule') WHERE EXISTS(SELECT 1 FROM screening_conflicts WHERE first_id=NEW.id)
 OR EXISTS(SELECT 1 FROM movies WHERE id=NEW.movie_id AND (age_rating='C' OR status!='now'))
 OR EXISTS(SELECT 1 FROM room_blocks WHERE room_id=NEW.room_id AND seat='*')
 OR EXISTS(SELECT 1 FROM bookings WHERE showtime_id=NEW.id);
END;
CREATE TRIGGER schedule_movie AFTER UPDATE OF duration,age_rating,status ON movies BEGIN
 SELECT RAISE(ABORT,'cinema_schedule') WHERE EXISTS(
 SELECT 1 FROM live_screenings s WHERE s.movie_id=NEW.id AND (
 (OLD.duration<>NEW.duration AND julianday(s.start_time)<=julianday('now') AND julianday(s.start_time)+OLD.duration/1440.0>julianday('now'))
 OR (julianday(s.start_time)>julianday('now') AND OLD.duration<>NEW.duration AND EXISTS(SELECT 1 FROM screening_conflicts WHERE first_id=s.id))
 OR (julianday(s.start_time)+s.duration/1440.0>julianday('now') AND (NEW.age_rating='C' OR NEW.status!='now'))));
END;

CREATE TRIGGER maintenance_guard BEFORE INSERT ON room_blocks BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE EXISTS(
 SELECT 1 FROM live_screenings s WHERE s.room_id=NEW.room_id AND julianday(s.start_time)+s.duration/1440.0>julianday('now')
 AND (EXISTS(SELECT 1 FROM booked_seats b WHERE b.showtime_id=s.id AND NEW.seat IN ('*',b.seat))
 OR EXISTS(SELECT 1 FROM seat_holds h JOIN seat_hold_sessions t ON t.id=h.hold_token WHERE h.showtime_id=s.id AND NEW.seat IN ('*',h.seat) AND t.expires_at>unixepoch('subsec')*1000)));
END;
CREATE TRIGGER sale_hold BEFORE INSERT ON seat_holds BEGIN
 SELECT RAISE(ABORT,'cinema_unavailable') WHERE NOT EXISTS(
 SELECT 1 FROM live_screenings s WHERE s.id=NEW.showtime_id AND s.age_rating!='C'
 AND NOT EXISTS(SELECT 1 FROM room_blocks WHERE room_id=s.room_id AND seat IN ('*',NEW.seat)));
END;
CREATE TRIGGER sale_final BEFORE INSERT ON bookings WHEN NEW.seat_hold_token IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'cinema_unavailable') WHERE NOT EXISTS(
 SELECT 1 FROM live_screenings s WHERE s.id=NEW.showtime_id AND s.age_rating!='C'
 AND NOT EXISTS(SELECT 1 FROM room_blocks WHERE room_id=s.room_id AND (seat='*' OR seat IN (SELECT value FROM json_each(NEW.seats)))))
 OR NOT EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND deleted_at IS NULL)
 OR EXISTS(SELECT 1 FROM json_each(NEW.combos) j LEFT JOIN combos c ON c.id=json_extract(j.value,'$.id')
 WHERE c.price IS NOT json_extract(j.value,'$.price') OR c.name IS NOT json_extract(j.value,'$.name'));
END;
CREATE TRIGGER checkin_guard BEFORE UPDATE OF status ON bookings WHEN NEW.status='checked_in' BEGIN
 SELECT RAISE(ABORT,'cinema_unavailable') WHERE NOT EXISTS(SELECT 1 FROM live_screenings WHERE id=NEW.showtime_id AND age_rating!='C');
END;
CREATE TRIGGER combo_history BEFORE DELETE ON combos BEGIN
 SELECT RAISE(ABORT,'cinema_combo') WHERE EXISTS(SELECT 1 FROM bookings b,json_each(b.combos) j WHERE json_extract(j.value,'$.id')=OLD.id);
END;
CREATE TRIGGER member_guard BEFORE UPDATE OF role,deleted_at ON users
WHEN OLD.role='user' AND (NEW.role!='user' OR NEW.deleted_at IS NOT NULL) BEGIN
 SELECT RAISE(ABORT,'cinema_member') WHERE EXISTS(SELECT 1 FROM bookings b JOIN showtimes s ON s.id=b.showtime_id JOIN movies m ON s.movie_id=m.id
 WHERE b.user_id=OLD.id AND b.status IN ('paid','pending','checked_in') AND julianday(s.start_time)+m.duration/1440.0>julianday('now'));
END;
DROP TRIGGER booked_seats_require_hold;
CREATE TRIGGER booked_seats_require_hold BEFORE INSERT ON booked_seats
BEGIN
  SELECT RAISE(ABORT, 'seat_hold_expired_or_not_owned') WHERE NOT EXISTS (
    SELECT 1 FROM seat_holds h JOIN seat_hold_sessions s ON s.id=h.hold_token JOIN bookings b ON b.id=NEW.booking_id
    WHERE h.showtime_id=NEW.showtime_id AND h.seat=NEW.seat
      AND s.showtime_id=NEW.showtime_id AND b.showtime_id=NEW.showtime_id
      AND s.id=b.seat_hold_token AND s.user_id=COALESCE(b.seller_id,b.user_id) AND b.status IN ('paid','pending')
      AND s.expires_at>CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)
      AND (b.status='paid' OR (b.expires_at=s.expires_at AND b.payment_provider='sepay'))
  );
END;

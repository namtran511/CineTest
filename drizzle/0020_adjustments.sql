-- Kept seats never leave booked_seats. Renew QR codes on a successful exchange.
DROP TRIGGER swap_guard;
CREATE TRIGGER swap_guard BEFORE INSERT ON swaps BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE NEW.deadline<=unixepoch()*1000 OR NOT EXISTS(SELECT 1 FROM seat_hold_sessions WHERE id=NEW.id AND user_id=NEW.actor AND showtime_id=NEW.show AND expires_at>=NEW.deadline)
 OR EXISTS(SELECT 1 FROM json_each(NEW.seats) j WHERE NOT EXISTS(SELECT 1 FROM seat_holds WHERE hold_token=NEW.id AND seat=j.value) AND NOT EXISTS(SELECT 1 FROM booked_seats WHERE booking_id=NEW.booking AND showtime_id=NEW.show AND seat=j.value))
 OR EXISTS(SELECT 1 FROM bookings WHERE code=NEW.new_code);
END;

DROP TRIGGER complete_swap;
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
 DELETE FROM booked_seats WHERE booking_id=NEW.booking AND (showtime_id!=NEW.show OR seat NOT IN (SELECT value FROM json_each(NEW.seats)));
 DELETE FROM admissions WHERE booking=NEW.booking;
 INSERT INTO booked_seats(id,booking_id,showtime_id,seat) SELECT hex(randomblob(16)),NEW.booking,NEW.show,value FROM json_each(NEW.seats) WHERE value NOT IN (SELECT seat FROM booked_seats WHERE booking_id=NEW.booking);
 INSERT INTO admissions SELECT hex(randomblob(10)),NEW.booking,value,NULL,NULL FROM json_each(NEW.seats);
 DELETE FROM seat_hold_sessions WHERE id=NEW.id;
 INSERT INTO refunds(id,booking,amount,kind,state,author,created) SELECT NEW.id,NEW.booking,-NEW.delta,'difference','requested',NEW.actor,NEW.completed WHERE NEW.delta<0;
END;

CREATE TRIGGER guard_adjustment BEFORE UPDATE OF released_amount ON bookings BEGIN
 SELECT RAISE(ABORT,'cinema_busy') WHERE OLD.status!='paid' OR OLD.discount_amount>0 OR OLD.seller_id=OLD.user_id
 OR OLD.food_state!='waiting' OR OLD.delivered_at IS NOT NULL OR OLD.total<=NEW.total OR NEW.total+NEW.released_amount!=OLD.total+OLD.released_amount
 OR NOT EXISTS(SELECT 1 FROM live_screenings WHERE id=OLD.showtime_id AND julianday(start_time)>=julianday('now','+60 minutes'))
 OR EXISTS(SELECT 1 FROM admissions WHERE booking=OLD.id AND entered IS NOT NULL)
 OR EXISTS(SELECT 1 FROM swaps WHERE booking=OLD.id AND state IN ('held','done'))
 OR EXISTS(SELECT 1 FROM refunds WHERE booking=OLD.id AND state='requested');
END;

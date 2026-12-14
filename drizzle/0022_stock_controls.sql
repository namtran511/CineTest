-- Consume ingredients at preparation, even if the customer never collects.
CREATE TRIGGER recipe_started AFTER UPDATE OF food_state ON bookings
 WHEN OLD.food_state='waiting' AND NEW.food_state='preparing' BEGIN
 UPDATE allocations SET state='issued',stamp=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE source=NEW.id AND state='held';
END;
-- A discarded, expired lot must not also decrement a fresh lot.
CREATE TABLE disposals(lot TEXT PRIMARY KEY REFERENCES lots(id),qty INTEGER NOT NULL,actor TEXT NOT NULL,stamp TEXT NOT NULL);
DROP TRIGGER consume_lots;
CREATE TRIGGER consume_lots AFTER UPDATE OF quantity ON inventory WHEN NEW.quantity<OLD.quantity BEGIN
 UPDATE lots SET remaining=remaining-min(remaining,max(0,OLD.quantity-NEW.quantity-coalesce(p.used,0)))
 FROM (SELECT id AS lot_id,sum(remaining) OVER (ORDER BY expiry,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) used
 FROM lots WHERE item=NEW.id AND remaining>0 AND expiry>=date('now','+7 hours')) p WHERE lots.id=p.lot_id
 AND NOT EXISTS(SELECT 1 FROM lots l JOIN disposals d ON l.id=d.lot WHERE l.item=NEW.id AND remaining>0);
END;
CREATE TRIGGER dispose_stock AFTER INSERT ON disposals BEGIN
 INSERT INTO movements SELECT 'expired:'||id,item,-remaining,'loss','Hết hạn '||label,NEW.actor,NEW.stamp FROM lots
 WHERE id=NEW.lot AND remaining>0 AND remaining=NEW.qty AND expiry<date('now','+7 hours');
 SELECT RAISE(ABORT,'lot_short') WHERE changes()!=1;
 UPDATE lots SET remaining=0 WHERE id=NEW.lot;
END;
CREATE TRIGGER prevent_expired_loss BEFORE UPDATE OF quantity ON inventory WHEN NEW.quantity<OLD.quantity BEGIN
 SELECT RAISE(ABORT,'lot_short') WHERE NEW.quantity<(SELECT coalesce(sum(remaining),0) FROM lots
 WHERE item=NEW.id AND expiry<date('now','+7 hours') AND NOT EXISTS(SELECT 1 FROM disposals WHERE lot=lots.id));
END;
CREATE TRIGGER prevent_expired_gift BEFORE INSERT ON membership_rewards WHEN NEW.type='combo' BEGIN
 SELECT RAISE(ABORT,'insufficient_stock') WHERE EXISTS(SELECT 1 FROM recipes r JOIN inventory i ON i.id=r.item WHERE r.combo='gift:popcorn'
 AND r.qty>i.quantity-i.reserved-(SELECT coalesce(sum(remaining),0) FROM lots WHERE item=r.item AND expiry<date('now','+7 hours')));
END;
CREATE TRIGGER sales_shift BEFORE INSERT ON till WHEN NEW.kind='opening' AND NEW.plan IS NULL
 AND EXISTS(SELECT 1 FROM users WHERE id=NEW.worker AND role='staff') BEGIN
 SELECT RAISE(ABORT,'till_closed');
END;

-- Opening a sales drawer records attendance. Other positions clock in independently.
CREATE TABLE attendance(plan TEXT PRIMARY KEY REFERENCES roster(id),worker TEXT NOT NULL REFERENCES users(id),arrival TEXT NOT NULL,departure TEXT);
CREATE TABLE handovers(closure TEXT PRIMARY KEY REFERENCES cash_closures(id),recipient TEXT NOT NULL REFERENCES users(id),note TEXT NOT NULL,accepted TEXT);
CREATE TABLE counter_orders(id TEXT PRIMARY KEY,worker TEXT NOT NULL REFERENCES users(id),combo TEXT NOT NULL,name TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 20),total INTEGER NOT NULL,stamp TEXT NOT NULL);
CREATE INDEX counter_time ON counter_orders(stamp);
CREATE VIEW selling AS SELECT t.worker FROM till t JOIN users u ON u.id=t.worker
 WHERE t.kind='opening' AND t.closure IS NULL AND u.deleted_at IS NULL AND (u.role='admin' OR
 EXISTS(SELECT 1 FROM roster r JOIN attendance a ON r.id=a.plan WHERE r.id=t.plan AND r.worker=t.worker
 AND r.duty='sales' AND a.departure IS NULL AND julianday('now')>=julianday(r.start) AND julianday('now')<julianday(r.finish)));
CREATE TRIGGER clock_sale AFTER INSERT ON till WHEN NEW.kind='opening' AND NEW.plan IS NOT NULL BEGIN
 INSERT INTO attendance SELECT r.id,r.worker,NEW.stamp,NULL FROM roster r WHERE id=NEW.plan AND worker=NEW.worker AND duty='sales'
 AND julianday('now')>=julianday(start) AND julianday('now')<julianday(finish) AND NOT EXISTS(SELECT 1 FROM attendance WHERE plan=r.id);
 SELECT RAISE(ABORT,'till_closed') WHERE NOT EXISTS(SELECT 1 FROM selling WHERE worker=NEW.worker);
END;
CREATE TRIGGER clock_close AFTER UPDATE OF closure ON till WHEN NEW.kind='opening' AND NEW.closure IS NOT NULL BEGIN
 UPDATE attendance SET departure=(SELECT closed_at FROM cash_closures WHERE id=NEW.closure) WHERE plan=NEW.plan AND departure IS NULL;
END;
CREATE TRIGGER require_drawer BEFORE INSERT ON bookings WHEN NEW.seller_id IS NOT NULL AND NEW.seat_hold_token IS NOT NULL BEGIN
 SELECT RAISE(ABORT,'till_closed') WHERE NOT EXISTS(SELECT 1 FROM selling WHERE worker=NEW.seller_id);
END;
CREATE TRIGGER sell_food AFTER INSERT ON counter_orders BEGIN
 SELECT RAISE(ABORT,'till_closed') WHERE NOT EXISTS(SELECT 1 FROM selling WHERE worker=NEW.worker);
 SELECT RAISE(ABORT,'cinema_unavailable') WHERE NOT EXISTS(SELECT 1 FROM combos WHERE id=NEW.combo AND name=NEW.name AND price*NEW.qty=NEW.total);
 INSERT INTO allocations SELECT 'counter:'||NEW.id,item,r.qty*NEW.qty,i.cost,'held',NULL FROM recipes r JOIN inventory i ON i.id=r.item WHERE combo=NEW.combo;
 UPDATE allocations SET state='issued',stamp=NEW.stamp WHERE source='counter:'||NEW.id;
 INSERT INTO till(id,worker,kind,amount,stamp) VALUES(NEW.id,NEW.worker,'food',NEW.total,NEW.stamp);
END;
DROP VIEW drawer;
CREATE VIEW drawer AS SELECT u.id,
 (SELECT count(*) FROM bookings WHERE seller_id=u.id AND payment_method='cash' AND paid_at IS NOT NULL AND shift_id IS NULL AND total>0) orders,
 (SELECT coalesce(sum(coalesce((SELECT old_total FROM swaps WHERE booking=b.id AND state='done' ORDER BY completed LIMIT 1),total)+released_amount),0) FROM bookings b WHERE seller_id=u.id AND payment_method='cash' AND paid_at IS NOT NULL AND shift_id IS NULL)
 + (SELECT coalesce(sum(amount),0) FROM till WHERE worker=u.id AND closure IS NULL) expected,
 (SELECT count(*) FROM till WHERE worker=u.id AND closure IS NULL) moves FROM users u;
CREATE TABLE suppliers(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,contact TEXT NOT NULL);
CREATE TABLE lots(id TEXT PRIMARY KEY,supplier TEXT NOT NULL REFERENCES suppliers(id),item TEXT NOT NULL REFERENCES inventory(id),label TEXT NOT NULL,expiry TEXT NOT NULL,received TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty>0),cost INTEGER NOT NULL CHECK(cost>=0),remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND qty),actor TEXT NOT NULL,UNIQUE(supplier,item,label));
CREATE INDEX lot_fefo ON lots(item,expiry,id) WHERE remaining>0;
CREATE TRIGGER receive_lot AFTER INSERT ON lots BEGIN
 SELECT RAISE(ABORT,'lot_short') WHERE NEW.expiry<date('now','+7 hours');
 INSERT INTO movements VALUES(NEW.id,NEW.item,NEW.qty,'in','Lô '||NEW.label,NEW.actor,NEW.received);
 UPDATE inventory SET cost=NEW.cost WHERE id=NEW.item;
END;
-- Residual stock from old movements has no expiry. Consume dated stock first.
CREATE TRIGGER valid_stock BEFORE UPDATE OF reserved ON inventory WHEN NEW.reserved>OLD.reserved BEGIN
 SELECT RAISE(ABORT,'lot_short') WHERE NEW.quantity-NEW.reserved<(SELECT coalesce(sum(remaining),0) FROM lots WHERE item=NEW.id AND expiry<date('now','+7 hours'));
END;
CREATE TRIGGER valid_issue BEFORE UPDATE OF state ON allocations WHEN NEW.state='issued' AND OLD.state='held' BEGIN
 SELECT RAISE(ABORT,'lot_short') WHERE NEW.qty>(SELECT quantity FROM inventory WHERE id=NEW.item)-
 (SELECT coalesce(sum(remaining),0) FROM lots WHERE item=NEW.item AND expiry<date('now','+7 hours'));
END;
CREATE TRIGGER consume_lots AFTER UPDATE OF quantity ON inventory WHEN NEW.quantity<OLD.quantity BEGIN
 UPDATE lots SET remaining=remaining-min(remaining,max(0,OLD.quantity-NEW.quantity-coalesce(p.used,0)))
 FROM (SELECT id AS lot_id,sum(remaining) OVER (ORDER BY expiry,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) used
 FROM lots WHERE item=NEW.id AND remaining>0 AND expiry>=date('now','+7 hours')) p WHERE lots.id=p.lot_id;
 SELECT RAISE(ABORT,'lot_short') WHERE NEW.quantity<(SELECT coalesce(sum(remaining),0) FROM lots WHERE item=NEW.id);
END;
CREATE TABLE daily_closes(day TEXT PRIMARY KEY,actor TEXT NOT NULL,stamp TEXT NOT NULL,summary TEXT NOT NULL,note TEXT NOT NULL);
CREATE TRIGGER lock_day BEFORE INSERT ON daily_closes BEGIN
 SELECT RAISE(ABORT,'day_locked') WHERE NEW.day>=date('now','+7 hours')
 OR EXISTS(SELECT 1 FROM till WHERE closure IS NULL AND date(stamp,'+7 hours')<=NEW.day)
 OR EXISTS(SELECT 1 FROM bookings WHERE shift_id IS NULL AND payment_method='cash' AND seller_id IS NOT NULL AND total>0 AND date(paid_at,'+7 hours')<=NEW.day)
 OR EXISTS(SELECT 1 FROM expenses WHERE approved IS NULL AND date(stamp,'+7 hours')=NEW.day)
 OR EXISTS(SELECT 1 FROM cash_closures WHERE expected!=counted AND date(closed_at,'+7 hours')=NEW.day AND NOT EXISTS(SELECT 1 FROM signoffs WHERE closure=cash_closures.id));
END;
CREATE TRIGGER lock_expense BEFORE INSERT ON expenses WHEN EXISTS(SELECT 1 FROM daily_closes WHERE day=date(NEW.stamp,'+7 hours')) BEGIN
 SELECT RAISE(ABORT,'day_locked');
END;

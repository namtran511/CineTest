import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const files = readdirSync("drizzle")
  .filter((x) => x.endsWith(".sql"))
  .sort();
const db = new DatabaseSync(":memory:");
const apply = (file) => db.exec(readFileSync("drizzle/" + file, "utf8"));
files.filter((x) => x < "0014").forEach(apply);
db.exec(`INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES('s','Staff','staff@example.test','test','staff','2026-01-01'),('u','Guest','user@example.test','test','user','2026-01-01');
INSERT INTO movies VALUES ('m','Phim thử','Test','[]',120,0,'P','/p','/b','Description','Director','[]','2026-01-01','now');
INSERT INTO rooms VALUES ('r','Phòng 1',4,6,'Standard');
INSERT INTO showtimes VALUES('t','m','r','2030-01-05T12:00:00.000Z',50000,'2D');
INSERT INTO bookings(id,user_id,showtime_id,seats,combos,total,code,status,created_at,payment_method,seller_id,paid_at) VALUES
 ('b','u','t','["A1","A2"]','[]',1200000,'CV001','checked_in','2026-02-02','cash','s','2026-02-02'),
 ('c','u','t','["B1"]','[]',300000,'CV002','paid','2026-02-02','bank',NULL,'2026-02-02');`);
files.filter((x) => x >= "0014").forEach(apply);
const one = (sql) => Object.values(db.prepare(sql).get())[0];
assert.equal(one("SELECT count(*) FROM admissions WHERE entered='legacy'"), 2);
assert.equal(one("SELECT count(*) FROM admissions WHERE entered IS NULL"), 1);
assert.equal(one("SELECT sum(total) FROM bookings"), 1500000);
assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
db.exec("INSERT INTO roster(id,worker,duty,start,finish) VALUES('live','s','sales',datetime('now','-1 hour'),datetime('now','+1 hour'));")
assert.throws(
  () =>
    db.exec("INSERT INTO till(id,worker,kind,amount,stamp,plan) VALUES('bad','s','opening',500000,'2026-02-02','live')"),
  /cinema_busy/,
);
db.exec(`INSERT INTO cash_closures VALUES('old','s',1200000,1200000,1,'','2026-02-02');
UPDATE bookings SET shift_id='old' WHERE id='b';
INSERT INTO till(id,worker,kind,amount,stamp,plan) VALUES('x','s','opening',500000,'2026-02-02','live'),('y','s','refund',-100000,'2026-02-02',NULL);
INSERT INTO bookings(id,user_id,showtime_id,seats,combos,total,code,status,created_at,payment_method,seller_id,paid_at) VALUES
('new','u','t','["C1"]','[]',1200000,'CV003','paid','2026-02-03','cash','s','2026-02-03');
INSERT INTO roster(id,worker,duty,start,finish) VALUES('d','s','sales','2030-01-05T16:00Z','2030-01-05T20:00Z');`);
assert.throws(
  () =>
    db.exec(
      "INSERT INTO roster(id,worker,duty,start,finish) VALUES('e','s','gate','2030-01-05T19:59Z','2030-01-05T21:00Z')",
    ),
  /shift_overlap/,
);
assert.equal(one("SELECT expected FROM drawer WHERE id='s'"), 1600000);
assert.throws(
  () => db.exec("INSERT INTO showtimes VALUES('early','m','r','2030-01-05T14:14:00.000Z',50000,'2D')"),
  /cinema_schedule/,
);
db.exec("INSERT INTO showtimes VALUES('ok','m','r','2030-01-05T14:15:00.000Z',50000,'2D')");
console.log("PASS migrated legacy admissions, foreign keys, overnight shifts, cash and 15-minute guard");

const { weekOf, coverageGaps, midnightOf } = await import("../lib/roster.js");
assert.equal(weekOf("2032-02-08")[0], "2032-02-02");
assert.equal(weekOf("2026-01-01")[0], "2025-12-29");
const begin = midnightOf("2032-02-08") + 22 * 3600000;
const hour = (n) => begin + n * 3600000;
const shift = (start, end, duty = "sales") => ({
  start: new Date(hour(start)).toISOString(),
  finish: new Date(hour(end)).toISOString(),
  duty,
});
assert.deepEqual(
  coverageGaps([shift(-1, 1), shift(1, 2), shift(3, 4), shift(1, 4, "food")], "sales", 1, begin, hour(4)),
  [{ from: hour(2), to: hour(3), count: 0 }],
);
assert.deepEqual(coverageGaps([], "sales", 1, begin, hour(4)), [{ from: begin, to: hour(4), count: 0 }]);
assert.deepEqual(coverageGaps([shift(0, 4), shift(1, 3)], "sales", 2, begin, hour(4)), [
  { from: begin, to: hour(1), count: 1 },
  { from: hour(3), to: hour(4), count: 1 },
]);
console.log("PASS local week, uncovered hours, adjacent handovers, overlapping shifts and minimum");

const { ledgerSummary } = await import("../lib/server/ledger.js");
db.exec(`INSERT INTO expenses(id,category,amount,source,document,author,approved,stamp)
  VALUES('abc','rent',500000,'bank','test','a','b','2026-12-14T05:00:00.000Z');
  INSERT INTO payment_events VALUES('test',NULL,'XX',98000,'test','test','in','late_payment','{}','2026-12-13T17:00:00.000Z');
  UPDATE bookings SET refund_status='pending' WHERE id='b';`);
const cashReport = (start, end) => db.prepare(ledgerSummary).get(start, end);
const lo = "2026-12-13T17:00:00.000Z",
  hi = "2026-12-13T17:00:00.001Z";
assert.equal(cashReport(lo, lo).expenses, 0);
assert.equal(cashReport("2026-12-12T17:00:00.000Z", lo).expenses, 0);
assert.equal(cashReport(lo, hi).expenses, 500000);
assert.equal(cashReport(lo, hi).unmatched, 98000);
assert.equal(cashReport("2026-02-01", "2026-02-04").legacyDue, 1200000);
db.exec(`INSERT INTO payment_resolutions VALUES('test','s','resolved','2026-12-14');
 UPDATE bookings SET refund_status='refunded' WHERE id='b';`);
assert.equal(cashReport(lo, hi).unmatched, 0);
assert.equal(cashReport("2026", "2100").returned, 1200000);
console.log("PASS date-only costs, non-overlapping periods, unresolved transfer and legacy refund audit");

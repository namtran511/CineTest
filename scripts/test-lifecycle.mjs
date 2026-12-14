import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { applyCredits, promoPrice } from "../lib/pricing.js";
import { canCheckIn } from "../lib/booking-rules.js";
import { expirePendingPayments } from "../lib/server/sepay.js";
import { ledgerSummary } from "../lib/server/ledger.js";
const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
for (const file of readdirSync("drizzle")
  .filter((f) => f.endsWith(".sql"))
  .sort())
  db.exec(readFileSync("drizzle/" + file, "utf8"));
const run = (sql, ...params) => db.prepare(sql).run(...params);
const read = (sql, ...params) => db.prepare(sql).get(...params);
const d1 = { prepare: (sql) => ({ run: () => run(sql) }), batch: (ss) => ss.map((s) => s.run()) };
const minute = (n) => new Date(Date.now() + n * 60000).toISOString();
db.exec(`INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES('s','Staff','staff@example.test','test','staff','2026-01-01'),('u','Guest','user@example.test','test','user','2026-01-01');
INSERT INTO movies VALUES ('m','Phim thử','Test','[]',120,0,'P','/p','/b','Description','Director','[]','2026-01-01','now');
INSERT INTO rooms VALUES ('r','Phòng 1',4,6,'Standard');
INSERT INTO combos VALUES ('cc','Corn','Test',30000,'/');
INSERT INTO inventory VALUES('corn','g',100,10,0,0);
INSERT INTO recipes VALUES('cc','corn',100);
INSERT INTO suppliers VALUES('v','Vendor','phone');`);
for (const n of [-150, 20, 200])
  run("INSERT INTO showtimes VALUES(?,'m','r',?,50000,'2D')", String(n), minute(n));
function order(id, show, food = false, discount = 0, promo = null) {
  const lines = [
    { seat: "A1", amount: 50000, discount },
    { seat: "A2", amount: 50000, discount: 0 },
  ];
  if (food) lines.push({ combo: "cc", amount: 30000, discount: 0 });
  run(
    `INSERT INTO bookings(id,user_id,showtime_id,seats,combos,total,code,status,created_at,payment_method,paid_at,lines,discount_amount,promo_id)
 VALUES(?,'u',?,'["A1","A2"]',?,?,?,'paid',?,'bank',?,?,?,?)`,
    id,
    String(show),
    food ? '[{"id":"cc","qty":1}]' : "[]",
    100000 + (food ? 30000 : 0) - discount,
    "CV" + id,
    minute(-250),
    minute(-250),
    JSON.stringify(lines),
    discount,
    promo,
  );
}
const credit = applyCredits([{ seat: "A1", amount: 150000 }], [{ id: "old", faceValue: 50000 }]);
assert.equal(credit[0].amount - credit[0].discount, 100000);
assert.equal(promoPrice(100000, 30, 5000), 95000);
db.exec(
  "INSERT INTO promotions(id,code,discount_percent,min_total,active,quota,ceiling) VALUES('p','TEST',30,0,1,1,5000)",
);
order("discount", 200, false, 5000, "p");
assert.throws(() => order("second", 200, false, 5000, "p"), /promo_invalid/);
run("UPDATE bookings SET status='cancelled' WHERE id='discount'");
order("second", 200, false, 5000, "p");
assert.equal(canCheckIn(31 * 60000), false);
order("blocked", 20);
run(
  "INSERT INTO refunds(id,booking,amount,kind,state,author,created) VALUES('r','blocked',100000,'full','requested','u',?)",
  minute(-60),
);
await expirePendingPayments(d1);
assert.equal(read("SELECT state FROM refunds WHERE id='r'").state, "expired");
const enter = (id) =>
  run("UPDATE admissions SET entered=?,agent='s' WHERE booking=? AND seat='A1'", minute(0), id);
enter("blocked");
assert.throws(() => enter("second"), /gate_closed/);
assert.throws(() => enter("blocked"), /gate_closed/);
console.log("PASS transfer cap, promotion quota and release, expired refund, gate window");
const lot = (id, days, qty) =>
  run(
    "INSERT INTO lots VALUES(?,'v','corn',?,date('now','+7 hours',?),?,?,100,?,'s')",
    id,
    id,
    "+" + days + " days",
    minute(0),
    qty,
    qty,
  );
lot("later", 60, 500);
lot("first", 5, 200);
order("absent", -150, true);
assert.throws(() => enter("absent"), /gate_closed/);
assert.throws(() => run("UPDATE bookings SET delivered_at=? WHERE id='absent'", minute(0)), /food_closed/);
order("partial", 20, true);
enter("partial");
run("UPDATE bookings SET food_state='preparing' WHERE id='partial'");
assert.equal(read("SELECT remaining FROM lots WHERE id='first'").remaining, 100);
// Simulate passage of screening time without changing the machine clock.
run("UPDATE bookings SET finished=? WHERE id='partial'", minute(0));
await expirePendingPayments(d1);
await expirePendingPayments(d1);
assert.equal(read("SELECT food_state FROM bookings WHERE id='absent'").food_state, "unclaimed");
assert.equal(read("SELECT food_state FROM bookings WHERE id='partial'").food_state, "waste");
assert.equal(read("SELECT points FROM users WHERE id='u'").points, 13);
assert.equal(read("SELECT count(*) n FROM admissions WHERE booking='partial' AND entered IS NULL").n, 1);
assert.equal(read("SELECT reserved FROM inventory").reserved, 0);
assert.equal(read("SELECT quantity FROM inventory").quantity, 600);
console.log("PASS partial and absent groups, once-only points, release vs waste");
const sale = () => run("INSERT INTO counter_orders VALUES('buy','s','cc','Corn',2,60000,?)", minute(0));
assert.throws(sale, /till_closed/);
run("INSERT INTO roster VALUES('plan','s','sales',?,?,NULL)", minute(-15), minute(60));
run("INSERT INTO till VALUES('open','s','opening',200000,?,NULL,'plan')", minute(0));
sale();
assert.throws(sale, /UNIQUE/);
assert.equal(read("SELECT expected FROM drawer WHERE id='s'").expected, 260000);
assert.equal(read("SELECT remaining FROM lots WHERE id='first'").remaining, 0);
assert.equal(read("SELECT remaining FROM lots WHERE id='later'").remaining, 400);
lot("past", 1, 100);
db.exec("UPDATE lots SET expiry='2001-01-01' WHERE id='past'");
run("INSERT INTO disposals VALUES('past',100,'s',?)", minute(0));
assert.equal(read("SELECT remaining FROM lots WHERE id='later'").remaining, 400);
assert.equal(read("SELECT quantity FROM inventory").quantity, 400);
const totals = read(ledgerSummary, minute(-5), minute(5));
assert.equal(totals.counter, 60000);
assert.equal(totals.cost, 30000);
assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
console.log("PASS drawer, stock FEFO, expiry disposal, retail sales, cost and foreign keys");

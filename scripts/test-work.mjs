import assert from "node:assert/strict";
import { createQaCustomer } from "./qa-customer.mjs";
import { quote, sumLines, allocate } from "../lib/pricing.js";
import { preview } from "../lib/schedule.js";
const sample = { roomId: "a", movieId: "m", price: 90000, startTime: "2030-01-05T12:00:00Z" };
const rule = {
  grade: "vip",
  day: "holiday",
  start: "19:00",
  end: "20:00",
  from: "2030-01-05",
  to: "2030-01-05",
  priority: 3,
  price: 110000,
};
const cfg = { rooms: { a: { A1: "vip" } }, holidays: ["2030-01-05"], rules: [rule] };
const lines = quote(cfg, sample, ["A1", "A2"]);
assert.equal(sumLines(lines), 200000);
assert.equal(quote(cfg, { ...sample, startTime: "2030-01-05T13:00:00Z" }, ["A1"])[0].amount, 90000);
assert.equal(allocate(lines, 110000, 1)[0].discount, 110000);
assert.equal(
  allocate(lines, 13333, 0).reduce((s, l) => s + l.discount, 0),
  13333,
);
assert.deepEqual(
  preview(
    [sample, ...["14", "15"].map((m) => ({ ...sample, startTime: "2030-01-05T14:" + m + ":00Z" }))],
    [],
    [{ id: "m", duration: 120, status: "now" }],
    [],
    0,
  ).map((x) => !!x.error),
  [false, true, false],
);
console.log("PASS pricing, rounding and turnover");
if (process.env.CINESTAR_DISPOSABLE_DB !== "yes")
  throw Error("Only run on a disposable demo database with CINESTAR_DISPOSABLE_DB=yes");
const base = process.env.CINESTAR_QA_PORT === "5174" ? "http://127.0.0.1:5174" : "http://127.0.0.1:5173",
  tag = crypto.randomUUID().slice(0, 7);
async function api(path, cookie, body, method = body ? "POST" : "GET", status = 200) {
  const response = await fetch(base + "/api/" + path, {
    method,
    headers: { cookie: cookie || "", connection: "close", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (status)
    assert.equal(
      response.status,
      status,
      path + " " + (body?.action || "") + " " + JSON.stringify(data).slice(0, 170),
    );
  return { ...data, cookie: response.headers.get("set-cookie")?.split(";")[0], http: response.status };
}
const admin = (await api("auth/login", null, { email: "admin@cineverse.vn", password: "Demo@123" })).cookie;
const guest = await createQaCustomer(base, {
  name: "QA " + tag,
  email: tag + "@cineverse.test",
  password: "GuestTest@123",
  birthDate: "1995-01-01",
});
const user = guest.cookie;
const create = async (type, v) => (await api("admin/" + type, admin, v, "POST", 201))[type.slice(0, -1)];
const run = (action, values = {}, who = admin, status = 200) =>
  api("work", who, { action, key: crypto.randomUUID(), ...values }, "POST", status);
const staff = await create("users", {
  name: "Gate " + tag,
  role: "staff",
  email: "gate" + tag + "@cineverse.test",
  password: "GateTest@123",
});
const gate = (await api("auth/login", null, { email: staff.email, password: "GateTest@123" })).cookie;
await run("duties", { target: staff.id, roles: ["gate"] });
await run("item", {}, gate, 403);
await run("review", {}, gate, 403);
await api("admin/analytics", gate, undefined, "GET", 403);
console.log("PASS immediate access restriction");
const { movies } = await api("bootstrap");
const room = await create("rooms", { name: "QA " + tag, rows: 4, cols: 10, type: "Standard" });
const startTime = new Date(Date.now() + 100 * 60000).toISOString();
const row = {
  movieId: movies.find((m) => m.status === "now").id,
  roomId: room.id,
  startTime,
  format: "2D",
  price: 100000,
};
const key = crypto.randomUUID();
await run("schedule", { rows: [row], key });
assert.ok((await run("schedule", { rows: [row], key })).recovered);
const show = (await api("bootstrap")).showtimes.find((x) => x.roomId === room.id).id;
const combo = await create("combos", {
  name: "QA " + tag,
  description: "Bắp thử",
  price: 30000,
  image: "/images/combo-solo.svg",
});
const policy = { refund: true, exchange: true, across: true, minutes: 60, limit: 1, fee: 0, minimum: 1 };
await run("policy", policy);
try {
  await run("item", { target: tag, unit: "gói", cost: 15000, minimum: 1 });
  await run("move", { target: tag, before: 0, kind: "in", qty: 1, reason: "QA initial" });
  await run("recipe", { target: combo.id, item: tag, qty: 1 });
  async function buy(seats, qty = 0, status = 201) {
    const holdToken = crypto.randomUUID();
    await api("showtimes/" + show + "/seats", user, { seats, holdToken }, "PUT");
    return api(
      "bookings",
      user,
      {
        holdToken,
        seats,
        showtimeId: show,
        paymentMethod: "bank",
        expectedTotal: 100000 * seats.length + 30000 * qty,
        combos: qty ? [{ id: combo.id, qty }] : [],
      },
      "POST",
      status,
    );
  }
  const race = await Promise.all([buy(["A1", "A2", "A3", "A4"], 1, 0), buy(["C1", "C2", "C3", "C4"], 1, 0)]);
  assert.deepEqual(race.map((r) => r.http).sort(), [201, 409]);
  const b = race.find((r) => r.booking).booking;
  const seats = ["B1", "B2", "B3", "B4"];
  const swap = crypto.randomUUID();
  const change = await run("swap", { key: swap, target: b.id, show, seats, code: b.code }, user);
  assert.equal(change.delta, 0);
  await run("commit", { target: b.id, swap }, user);
  const fresh = (await api("bookings/" + b.id, user)).booking;
  assert.notEqual(fresh.code, b.code);
  assert.deepEqual(fresh.seats, seats);
  assert.equal(
    fresh.lines.reduce((n, l) => n + l.amount - l.discount, 0),
    fresh.total,
  );
  const issue = { target: b.id, code: fresh.code, part: "all" };
  assert.ok(!(await run("print", issue)).reprint);
  assert.ok((await run("print", issue)).reprint);
  console.log("PASS last stock, swap, original and duplicate print");
  const deliver = () => api("staff/operations", admin, { action: "deliver", id: b.id }, "POST", 0);
  assert.deepEqual((await Promise.all([deliver(), deliver()])).map((x) => x.http).sort(), [200, 409]);
  const stock = (await api("work", admin)).stock.find((x) => x.id === tag);
  assert.equal(stock.quantity, 0);
  assert.equal(stock.reserved, 0);
  const scan = (order, ids) =>
    api(
      "bookings/" + order.id,
      gate,
      { action: "checkin", code: order.code, tickets: ids.map((i) => order.admissions[i].id) },
      "PATCH",
      0,
    );
  assert.equal((await scan(b, [0])).http, 409);
  const first = await Promise.all([scan(fresh, [0, 1]), scan(fresh, [0, 1])]);
  assert.deepEqual(first.map((x) => x.http).sort(), [200, 409]);
  const gateView = first.find((x) => x.booking).booking;
  assert.ok(!("total" in gateView) && !("pointsEarned" in gateView));
  assert.equal((await api("bookings/" + b.id, user)).booking.pointsEarned, 0);
  assert.equal((await scan(fresh, [2, 3])).http, 200);
  assert.equal((await api("bookings/" + b.id, user)).booking.pointsEarned, 43);
  console.log("PASS split admission, duplicate delivery and points");
  const refund = (await buy(["D1"])).booking;
  const rid = crypto.randomUUID();
  await run("refund", { key: rid, target: refund.id, code: refund.code, reason: "QA refund" }, user);
  const review = { target: rid, approve: true, reason: "QA verified" };
  await run("review", review);
  await run("review", review, admin, 409);
  const pay = {
    target: rid,
    state: "paid",
    method: "cash",
    document: "QA-" + tag,
    reason: "QA issued",
    amount: 100000,
  };
  await run("pay", pay);
  await run("pay", pay, admin, 409);
  assert.equal((await api("bookings/" + refund.id, user)).booking.compensation, "money");
  console.log("PASS refund approval and disbursement once");
  const partial = (await buy(["D2", "D3"])).booking;
  assert.equal((await scan(partial, [0])).http, 200);
  await api("bookings/" + partial.id, user, { action: "cancel" }, "PATCH", 409);
  const incident = () =>
    api("admin/incidents/cancel", admin, { showtimeId: show, confirm: "HUY_SUAT_CHIEU" });
  assert.equal((await incident()).remaining, 1);
  assert.equal((await incident()).remaining, 0);
  assert.equal((await incident()).remaining, 0);
  assert.equal((await api("work", admin)).stock.find((x) => x.id === tag).quantity, 0);
  assert.equal((await api("bookings/" + partial.id, user)).booking.status, "cancelled");
  console.log("PASS interrupted incident and stock retained");
} finally {
  await run("policy", { ...policy, exchange: false, refund: false, across: false });
}

// Compare period deltas, including any already-present QA receipts.
const snapshot = async () => (await api("admin/analytics", admin)).finance;
const before = await snapshot();
await run("duties", { target: staff.id, roles: ["finance", "sales"] });
const slot = { target: staff.id, duty: "sales", start: "2032-02-06T22:00", finish: "2032-02-07T02:00" };
await run("plan", slot);
await run("plan", { ...slot, start: "2032-02-07T01:30" }, admin, 409);
const expense = crypto.randomUUID();
await run(
  "expense",
  {
    key: expense,
    category: "Thuê",
    source: "bank",
    document: "EXP-" + tag,
    amount: 500000,
    day: new Date(Date.now() + 25200000).toISOString().slice(0, 10),
    reason: "QA cost",
  },
  gate,
);
await run("approveExpense", { target: expense }, gate, 409);
await run("approveExpense", { target: expense });
const second = await create("showtimes", {
  ...row,
  startTime: new Date(Date.now() + 500 * 60000).toISOString(),
  price: 1000000,
});
const free = await create("combos", {
  name: "QA bonus " + tag,
  description: "Combo đi kèm",
  price: 0,
  image: "/images/combo-solo.svg",
});
await run("item", { target: tag, unit: "gói", cost: 300000, minimum: 1 });
await run("move", { target: tag, before: 0, kind: "in", qty: 1, reason: "QA profit" });
await run("recipe", { target: free.id, item: tag, qty: 1 });
const previous = (await api("bootstrap")).tariff || { rules: [], rooms: {}, holidays: [] };
const tariffKey = crypto.randomUUID();
await run("tariff", {
  key: tariffKey,
  config: { ...previous, rooms: { ...previous.rooms, [room.id]: { A1: "pair", A2: "pair" } } },
});
try {
  const holdToken = crypto.randomUUID();
  const path = "showtimes/" + second.id + "/seats";
  await api(path, user, { holdToken, seats: ["A1"] }, "PUT", 400);
  await api(path, user, { holdToken, seats: ["A1", "A2"] }, "PUT");
  const pay = {
    seats: ["A1", "A2"],
    holdToken,
    showtimeId: second.id,
    paymentMethod: "bank",
    combos: [{ id: free.id, qty: 1 }],
  };
  await api("bookings", user, { ...pay, expectedTotal: 1 }, "POST", 409);
  const sale = (await api("bookings", user, { ...pay, expectedTotal: 2000000 }, "POST", 201)).booking;
  await api("staff/operations", admin, { action: "deliver", id: sale.id });
  const after = await snapshot();
  for (const [label, delta] of Object.entries({
    "Thu thuần theo dòng tiền": 2000000,
    "Giá vốn đã xuất": 300000,
    "Chi phí được duyệt": 500000,
    "Lợi nhuận ước tính": 1200000,
  }))
    assert.equal(after[label] - before[label], delta, label);
  console.log(
    "PASS overnight staffing, dual approval, pair, price confirmation, profit 1200000. QA print",
    sale.code,
  );
} finally {
  await run("tariff", { config: { ...previous, id: tariffKey } });
}

const replacement = await create("users", {
  name: "Backup " + tag,
  role: "staff",
  email: "backup" + tag + "@cineverse.test",
  password: "GateTest@123",
});
const week = "work?week=2032-02-05";
const ownRoster = async () => (await api(week, gate)).roster;
await run("duties", { target: replacement.id, roles: ["sales"] });
const scheduled = (await ownRoster())[0];
assert.equal(scheduled.worker, staff.id);
const days = { ...slot, days: 7, start: "2032-02-02T22:00", finish: "2032-02-03T02:00" };
await run("plan", days, admin, 409);
assert.equal((await ownRoster()).length, 1, "Conflict on day five must roll back the entire week");
await run("plan", { ...days, target: replacement.id });
assert.equal((await ownRoster()).length, 1);
const visible = (await api(week, admin)).roster.filter((r) => r.worker === replacement.id);
assert.equal(visible.length, 7);
await run("substitute", { target: scheduled.id, email: replacement.email }, gate);
await run("approveShift", { target: scheduled.id, worker: replacement.id }, admin, 409);
await run("substitute", { target: visible[0].id, email: staff.email });
await run("approveShift", { target: visible[0].id, worker: staff.id }, gate, 403);
await run("approveShift", { target: visible[0].id, worker: staff.id });
assert.equal((await ownRoster()).length, 2);
console.log("PASS week, overlap rollback, worker scope, shift change authorization");

await run("duties", { target: staff.id, roles: ["sales", "shift"] });
await run("drawer", { kind: "opening", amount: 500000, reason: "QA opening" }, gate);
const close = { action: "close", orders: 0, counted: 499000, expected: 500000, reason: "Test discrepancy" };
await api("staff/operations", gate, close);
await api("staff/operations", gate, close, "POST", 409);
const closed = (await api("work", admin)).discrepancies.find((x) => x.seller_id === staff.id);
assert.equal(closed.counted, 499000);
const sign = { target: closed.id, reason: "QA independently reviewed" };
await run("sign", sign, gate, 409);
await run("sign", sign, admin);
await run("sign", sign, admin, 409);
assert.equal(
  (await api("work", admin)).discrepancies.some((x) => x.id === closed.id),
  false,
);
await run("drawer", { kind: "extra", amount: 1000, reason: "QA adjustment after close" }, gate);
assert.equal((await api("staff/operations", gate)).cash.expected, 1000);
await api("staff/operations", gate, { action: "close", orders: 0, counted: 1000, expected: 1000 });
assert.equal((await api("staff/operations", gate)).cash.expected, 0);
console.log("PASS split sign-off, duplicate close, adjustment assigned to next shift");

// A member gift is priced in points, and is issued from stock only on handover.
const giftRoom = await create("rooms", { name: "Gift " + tag, rows: 4, cols: 10, type: "Standard" });
const giftShow = await create("showtimes", { ...row, roomId: giftRoom.id, price: 500000 });
const giftHold = crypto.randomUUID();
await api("showtimes/" + giftShow.id + "/seats", user, { holdToken: giftHold, seats: ["A1"] }, "PUT");
const giftOrder = (
  await api(
    "bookings",
    user,
    {
      holdToken: giftHold,
      showtimeId: giftShow.id,
      seats: ["A1"],
      paymentMethod: "bank",
      expectedTotal: 500000,
    },
    "POST",
    201,
  )
).booking;
await api(
  "bookings/" + giftOrder.id,
  admin,
  { action: "checkin", code: giftOrder.code, tickets: [giftOrder.admissions[0].id] },
  "PATCH",
);
const points = async () => (await api("bootstrap", user)).membership.points;
const balance = await points();
assert.ok(balance >= 80);
const redeem = (status) => api("membership/redeem", user, { rewardKey: "popcorn-combo" }, "POST", status);
const recipe = { target: "gift:popcorn", item: tag };
await run("recipe", { ...recipe, qty: 1 });
try {
  await redeem(409);
  assert.equal(await points(), balance);
  const restock = () => run("move", { target: tag, before: 0, kind: "in", qty: 1, reason: "QA gift stock" });
  await restock();
  const { reward } = await redeem(201);
  assert.equal(await points(), balance - 80);
  const handOver = () => api("admin/rewards/" + reward.id, admin, { action: "fulfill" }, "PATCH", 0);
  await run("move", { target: tag, before: 1, kind: "loss", qty: 1, reason: "QA unavailable" });
  assert.equal((await handOver()).http, 409);
  await restock();
  assert.deepEqual((await Promise.all([handOver(), handOver()])).map((x) => x.http).sort(), [200, 409]);
  const stock = (await api("work", admin)).stock.find((x) => x.id === tag);
  assert.equal(stock.quantity, 0);
  assert.equal(stock.reserved, 0);
  console.log(
    "PASS gift stock, redemption points, shortage at handover, restocking and duplicate fulfillment",
  );
} finally {
  await run("recipe", { ...recipe, qty: 0 });
}

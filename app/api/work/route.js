import { requireUser, demand } from "@/lib/server/auth";
import { can, duties } from "@/lib/duties";
import { api, jsonBody, HttpError, stringField } from "@/lib/server/http";
import { getDb, getEnv } from "@/lib/server/db";
import { getBooking } from "@/lib/server/bookings";
import { replaceSeatHold, releaseSeatHold } from "@/lib/server/seat-holds";
import { quote, sumLines, pair } from "@/lib/pricing";
import { paymentConfiguration, paymentInstructions, expirePendingPayments } from "@/lib/server/sepay";
import { preview } from "@/lib/schedule";
import { getCatalog } from "@/lib/server/catalog";
import { hashToken } from "@/lib/server/password";
import { weekOf, midnightOf } from "@/lib/roster";
import { counterInfo, counterSteps } from "@/lib/server/counter";
import { z } from "zod";

const check = (ok, msg = "Dữ liệu không hợp lệ hoặc đã thay đổi.") => {
  if (!ok) throw new HttpError(409, msg);
};
const read = async (db, key) =>
  JSON.parse((await db.prepare("SELECT value FROM metadata WHERE key=?").bind(key).first())?.value || "{}");
const num = (v, min = 0, max = 1000000000) => {
  check(Number.isSafeInteger(v) && v >= min && v <= max);
  return v;
};
const str = (v) => stringField(v, "Thông tin", 1, 100);
const clock = (v) => {
  const d = new Date(v + "+07:00");
  check(
    Number.isFinite(d.getTime()) && new Date(d.getTime() + 25200000).toISOString().slice(0, 16) === v,
    "Ngày giờ không hợp lệ.",
  );
  return d.toISOString();
};
const schema = z.object({
  rooms: z.record(z.record(z.enum(["standard", "vip", "pair"]))),
  holidays: z.array(z.string().date()),
  rules: z.array(
    z.object({
      id: z.string().min(1),
      grade: z.enum(["standard", "vip", "pair"]),
      day: z.enum(["all", "weekday", "weekend", "holiday"]),
      from: z.string().date(),
      to: z.string().date(),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      end: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/),
      priority: z.number().int().min(0).max(999),
      price: z.number().int().min(10000).max(1000000),
    }),
  ),
});
async function own(user, id) {
  const b = await getBooking(id,false);
  if (!b || !((user.role === "user" && b.userId === user.id) || can(user, "sales")))
    throw new HttpError(403, "Không có quyền với đơn này.");
  return b;
}
export const GET = api(async (request) => {
  const user = await requireUser(request),
    db = await getDb(),
    params = new URL(request.url).searchParams;
  const list = async (sql, ...args) =>
    (
      await db
        .prepare(sql)
        .bind(...args)
        .all()
    ).results;
  await expirePendingPayments(db);
  const policy = await read(db, "policy");
  const id = params.get("booking");
  if (id) {
    const b = await own(user, id);
    const swap = await db
      .prepare(
        "SELECT id,show,seats,delta,fee,deadline,new_code FROM swaps WHERE booking=? AND state='held' AND deadline>?",
      )
      .bind(id, Date.now())
      .first();
    const c = paymentConfiguration(getEnv());
    if (swap && swap.delta > 0 && c.configured)
      swap.payment = paymentInstructions({
        payment_provider: "sepay",
        status: "pending",
        payment_destination: JSON.stringify({ bank: c.bank, account: c.account, accountName: c.accountName }),
        code: swap.new_code,
        total: swap.delta,
      });
    return Response.json({
      swap,
      refunds: await list("SELECT id,state,amount,kind,method FROM refunds WHERE booking=?", id),
      policy,
      exchanges: (await list("SELECT id FROM swaps WHERE booking=? AND state='done'", id)).length,
      b,
    });
  }
  demand(user, ...Object.keys(duties));
  const manager = can(user, "shift"),
    finance = can(user, "finance"),
    stock = can(user, "stock");
  const rosterQuery = `SELECT r.*,u.name, (u.deleted_at IS NOT NULL OR u.role!='staff'
      OR NOT EXISTS(SELECT 1 FROM json_each(u.duties) WHERE value=r.duty)) unavailable
      FROM roster r JOIN users u ON u.id=r.worker WHERE (? OR worker=?)`;
  if (params.has("week")) {
    const day = params.get("week");
    check(
      z.string().date().safeParse(day).success && day >= "1900-01-01" && day < "9999-01-01",
      "Ngày tra cứu không hợp lệ.",
    );
    const first = weekOf(day)[0];
    // Include the overnight tail of Sunday for the coverage calculation.
    return Response.json({
      roster: await list(
        rosterQuery + " AND finish>? AND start<? ORDER BY start, r.id",
        +manager,
        user.id,
        new Date(midnightOf(first)).toISOString(),
        new Date(midnightOf(first, 8)).toISOString(),
      ),
    });
  }
  return Response.json({
    serverNow: Date.now(),
    ...(await counterInfo(user, list)),
    policy,
    staff: manager
      ? await list("SELECT id,name,duties FROM users WHERE role='staff' AND deleted_at IS NULL")
      : [],
    discrepancies: manager
      ? await list(
          "SELECT c.*,u.name FROM cash_closures c JOIN users u ON c.seller_id=u.id LEFT JOIN signoffs s ON c.id=s.closure WHERE c.expected!=c.counted AND s.closure IS NULL ORDER BY c.closed_at DESC LIMIT 100",
        )
      : [],
    roster: await list(
      rosterQuery + " AND start<=? AND finish>? ORDER BY start",
      0,
      user.id,
      new Date().toISOString(),
      new Date().toISOString(),
    ),
    stock: stock
      ? await list(
          "SELECT *,max(0,quantity-reserved-(SELECT coalesce(sum(remaining),0) FROM lots WHERE item=inventory.id AND expiry<date('now','+7 hours'))) available FROM inventory",
        )
      : [],
    recipes: stock ? await list("SELECT * FROM recipes") : [],
    movements: stock ? await list("SELECT * FROM movements ORDER BY stamp DESC LIMIT 40") : [],
    refunds: can(user, "approve", "finance")
      ? await list(
          `SELECT r.*,b.code,b.discount_amount,b.points_spent,b.delivered_at,
             b.total+b.released_amount+coalesce((SELECT sum(-delta) FROM swaps WHERE state='done' AND booking=b.id AND delta<0),0) received,
             (SELECT coalesce(sum(amount),0) FROM refunds WHERE booking=b.id AND state='paid') returned,
             (SELECT reason FROM actions WHERE id=r.id) reason,
             json_array_length(b.seats) seats
             FROM refunds r JOIN bookings b ON b.id=r.booking
             ORDER BY (r.state IN ('paid','rejected','expired','withdrawn')),r.created DESC LIMIT 100`,
        )
      : [],
    expenses: finance
      ? await list(
          "SELECT e.*,a.reason FROM expenses e LEFT JOIN actions a ON a.id=e.id ORDER BY (approved IS NOT NULL),e.stamp DESC LIMIT 100",
        )
      : [],
    till: can(user, "sales", "finance", "shift")
      ? await list("SELECT * FROM till WHERE worker=? AND closure IS NULL", user.id)
      : [],
    batches: user.role === "admin" ? await list("SELECT id,count(*) n FROM batches GROUP BY id") : [],
  });
});

export const POST = api(async (request) => {
  const u = await requireUser(request),
    db = await getDb(),
    b = await jsonBody(request);
  const { action: a, target: t = "" } = b,
    id = str(b.key),
    now = new Date().toISOString();
  check(/^[a-f0-9-]{36}$/.test(id) && typeof t === "string" && t.length <= 100);
  const q = (sql, ...args) => db.prepare(sql).bind(...args);
  const fingerprint = await hashToken(JSON.stringify(b));
  const prior = await q("SELECT * FROM actions WHERE id=?", id).first();
  if (prior) {
    check(
      prior.actor === u.id && prior.kind === a && prior.target === t && prior.fingerprint === fingerprint,
    );
    return Response.json({ ok: true, recovered: true });
  }
  const admin = () => demand(u);
  const reason = stringField(b.reason || "", "Lý do", 0, 300);
  await expirePendingPayments(db);
  const policy = await read(db, "policy");
  let steps = [],
    result = {};
  const save = (key, v) =>
    q(
      "INSERT INTO metadata(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      key,
      JSON.stringify(v),
    );
  switch (a) {
    case "schedule": {
      admin();
      const parsed = z
        .array(
          z.object({
            movieId: z.string(),
            roomId: z.string(),
            format: z.string().trim().min(1).max(100),
            price: z.number().int().min(10000).max(1000000),
            startTime: z.string().datetime(),
          }),
        )
        .min(1)
        .max(25)
        .safeParse(b.rows);
      check(parsed.success, "Chọn 1–25 suất hợp lệ mỗi đợt.");
      const catalog = await getCatalog(true);
      const reviewed = preview(parsed.data, catalog.showtimes, catalog.movies);
      check(
        reviewed.every((x) => !x.error && catalog.rooms.some((r) => r.id === x.roomId)),
        "Lịch vừa thay đổi. Xem lại trước khi lưu.",
      );
      for (const r of reviewed) {
        const key = crypto.randomUUID();
        steps.push(
          q(
            "INSERT INTO showtimes(id,movie_id,room_id,start_time,format,price) VALUES(?,?,?,?,?,?)",
            key,
            r.movieId,
            r.roomId,
            r.startTime,
            r.format,
            r.price,
          ),
          q("INSERT INTO batches VALUES(?,?)", id, key),
        );
      }
      break;
    }
    case "undo":
      admin();
      steps = [
        q(
          "DELETE FROM showtimes WHERE id IN(SELECT show FROM batches WHERE id=?) AND NOT EXISTS(SELECT 1 FROM bookings WHERE showtime_id=showtimes.id) AND NOT EXISTS(SELECT 1 FROM seat_hold_sessions WHERE showtime_id=showtimes.id AND expires_at>unixepoch()*1000) AND NOT EXISTS(SELECT 1 FROM swaps WHERE old_show=showtimes.id)",
          t,
        ),
      ];
      break;
    case "duties":
      admin();
      check(t !== u.id && Array.isArray(b.roles) && b.roles.every((k) => Object.hasOwn(duties, k)));
      steps = [
        q(
          "UPDATE users SET duties=? WHERE id=? AND role='staff' AND deleted_at IS NULL",
          JSON.stringify(b.roles),
          t,
        ),
      ];
      break;
    case "policy":
      admin();
      steps = [
        save("policy", {
          refund: b.refund === true,
          exchange: b.exchange === true,
          across: b.across === true,
          minutes: num(b.minutes, 60, 1440),
          limit: num(b.limit, 1, 5),
          fee: num(b.fee),
          minimum: num(b.minimum, 1, 50),
        }),
      ];
      break;
    case "tariff": {
      admin();
      const parsed = schema.safeParse(b.config);
      check(parsed.success, "Kiểm tra giá, ngày và giờ.");
      const c = parsed.data;
      for (const [room, map] of Object.entries(c.rooms)) {
        const r = await q("SELECT * FROM rooms WHERE id=?", room).first();
        for (const seat of Object.keys(map)) {
          check(
            r && /^[A-Z][1-9]\d?$/.test(seat) && seat.charCodeAt(0) - 65 < r.rows && +seat.slice(1) <= r.cols,
          );
          const other = pair(c, { roomId: room }, seat);
          check(!other || map[other] === "pair", "Ghế đôi phải đủ cặp lẻ – chẵn.");
        }
      }
      for (const x of c.rules) {
        check(x.from <= x.to && x.start < x.end);
        check(
          !c.rules.some(
            (y) =>
              x.grade === y.grade &&
              (x.day === y.day || x.day === "all" || y.day === "all") &&
              x.priority === y.priority &&
              x.price !== y.price &&
              x.from <= y.to &&
              x.to >= y.from &&
              x.start < y.end &&
              x.end > y.start,
          ),
          "Trùng ưu tiên và khung giá.",
        );
      }
      steps = [
        q(
          "INSERT INTO metadata(key,value) SELECT 'tariff',? WHERE ? IS (SELECT json_extract(value,'$.id') FROM metadata WHERE key='tariff') ON CONFLICT(key) DO UPDATE SET value=excluded.value",
          JSON.stringify({ ...c, id }),
          b.config.id ?? null,
        ),
      ];
      break;
    }
    case "item":
      demand(u, "stock");
      steps = [
        q(
          "INSERT INTO inventory(id,unit,cost,minimum) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET cost=excluded.cost,minimum=excluded.minimum WHERE unit=excluded.unit",
          str(t),
          str(b.unit),
          num(b.cost),
          num(b.minimum),
        ),
      ];
      break;
    case "move": {
      demand(u, "stock");
      check(reason.length >= 3 && ["in", "out", "loss", "count"].includes(b.kind));
      const qty = num(b.qty, b.kind === "count" ? 0 : 1);
      steps = [
        q(
          "INSERT INTO movements SELECT ?,id,iif(?='count',?-quantity,?),?,?,?,? FROM inventory WHERE id=? AND quantity=?",
          id,
          b.kind,
          qty,
          b.kind === "in" ? qty : -qty,
          b.kind,
          reason,
          u.id,
          now,
          t,
          num(b.before),
        ),
      ];
      break;
    }
    case "recipe":
      demand(u, "stock");
      check(t === "gift:popcorn" || (await q("SELECT id FROM combos WHERE id=?", t).first()));
      steps = [
        b.qty === 0
          ? q("DELETE FROM recipes WHERE combo=? AND item=?", t, str(b.item))
          : q(
              "INSERT INTO recipes VALUES(?,?,?) ON CONFLICT(combo,item) DO UPDATE SET qty=excluded.qty",
              t,
              str(b.item),
              num(b.qty, 1, 10000),
            ),
      ];
      break;
    case "plan": {
      demand(u, "shift");
      check(Object.hasOwn(duties, b.duty));
      const start = Date.parse(clock(b.start)),
        finish = Date.parse(clock(b.finish));
      check(finish > start && finish - start <= 86400000, "Ca phải dài hơn 0 và tối đa 24 giờ.");
      const shifts = Array.from({ length: num(b.days ?? 1, 1, 7) }, (_, i) => ({
        id: i ? id + "-" + i : id,
        start: new Date(start + i * 86400000).toISOString(),
        finish: new Date(finish + i * 86400000).toISOString(),
      }));
      steps = [
        q(
          `INSERT INTO roster SELECT json_extract(j.value,'$.id'),u.id,?,json_extract(j.value,'$.start'),json_extract(j.value,'$.finish'),NULL
          FROM users u CROSS JOIN json_each(?) j WHERE u.id=? AND role='staff' AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM json_each(u.duties) WHERE value=?)`,
          b.duty,
          JSON.stringify(shifts),
          t,
          b.duty,
        ),
      ];
      break;
    }
    case "substitute":
      demand(u, ...Object.keys(duties));
      steps = [
        q(
          "UPDATE roster SET substitute=(SELECT id FROM users WHERE email=? AND role='staff' AND deleted_at IS NULL) WHERE id=? AND (worker=? OR ?) AND start>? AND EXISTS(SELECT 1 FROM users,json_each(users.duties) j WHERE users.id!=roster.worker AND email=? AND j.value=roster.duty AND role='staff' AND deleted_at IS NULL)",
          str(b.email),
          t,
          u.id,
          +can(u, "shift"),
          now,
          str(b.email),
        ),
      ];
      break;
    case "approveShift":
      demand(u, "shift");
      steps = [
        q(
          "UPDATE roster SET worker=substitute,substitute=NULL WHERE id=? AND substitute=? AND start>? AND EXISTS(SELECT 1 FROM users u,json_each(u.duties) j WHERE u.id=roster.substitute AND j.value=roster.duty AND u.role='staff' AND u.deleted_at IS NULL)",
          t,
          str(b.worker),
          now,
        ),
      ];
      break;
    case "drawer":
      demand(u, "sales");
      if (b.kind === "opening" && u.role !== "admin") check(t, "Chọn ca bán vé đang làm để mở quỹ.");
      if (b.kind !== "opening") check(!t, "Chỉ chọn ca khi mở quỹ.");
      check(["opening", "extra", "deposit"].includes(b.kind) && reason.length >= 3);
      steps = [
        q(
          "INSERT INTO till(id,worker,kind,amount,stamp,plan) SELECT ?,?,?,?,?,? WHERE ? IS NULL OR EXISTS(SELECT 1 FROM roster WHERE id=? AND worker=? AND start<=? AND finish>?)",
          id,
          u.id,
          b.kind,
          num(b.amount) * (b.kind === "deposit" ? -1 : 1),
          now,
          t || null,
          t || null,
          t,
          u.id,
          now,
          now,
        ),
      ];
      break;
    case "sign":
      demand(u, "shift");
      check(reason.length >= 3);
      steps = [
        q(
          "INSERT INTO signoffs SELECT id,?,?,? FROM cash_closures WHERE id=? AND seller_id!=? AND counted!=expected",
          u.id,
          now,
          reason,
          t,
          u.id,
        ),
      ];
      break;
    case "reverse":
      demand(u, "finance");
      check(reason.length >= 3);
      steps = [
        q(
          "INSERT INTO expenses(id,category,amount,source,document,author,stamp,original) SELECT ?,category,-amount,source,?,?,?,id FROM expenses WHERE id=? AND approved IS NOT NULL AND original IS NULL",
          id,
          str(b.document),
          u.id,
          now,
          t,
        ),
      ];
      break;
    case "expense":
      demand(u, "finance");
      check(reason.length >= 3 && ["cash", "bank"].includes(b.source));
      steps = [
        q(
          "INSERT INTO expenses(id,category,amount,source,document,author,stamp,original) VALUES(?,?,?,?,?,?,?,?)",
          id,
          str(b.category),
          num(b.amount, 1),
          b.source,
          str(b.document),
          u.id,
          clock(b.day + "T00:00"),
          null,
        ),
      ];
      break;
    case "approveExpense":
      demand(u, "finance");
      steps = [
        q("UPDATE expenses SET approved=? WHERE id=? AND approved IS NULL AND author!=?", u.id, t, u.id),
        q(
          "INSERT INTO till(id,worker,kind,amount,stamp) SELECT id,?,'expense',-amount,? FROM expenses WHERE id=? AND source='cash' AND changes()=1",
          u.id,
          now,
          t,
        ),
      ];
      break;
    case "withdraw": {
      const order = await own(u, t);
      check(order.code === b.code);
      steps = [
        q(
          "UPDATE refunds SET state='withdrawn' WHERE id=? AND booking=? AND kind='full' AND state='requested' AND (author=? OR ?)",
          str(b.request),
          t,
          u.id,
          +(order.userId === u.id),
        ),
      ];
      break;
    }
    case "trim": {
      const order = await own(u, t);
      check(
        order.code === b.code &&
          order.lines &&
          !order.walkIn &&
          !order.discountAmount &&
          order.status === "paid",
      );
      const removed = order.lines.filter((x) => x.seat && Array.isArray(b.seats) && b.seats.includes(x.seat));
      check(removed.length > 0 && removed.length < order.seats.length, "Chọn một phần số ghế trong đơn.");
      const lines = order.lines.filter((x) => !removed.includes(x));
      check(
        removed.every(
          (x) =>
            x.grade !== "pair" ||
            removed.some((y) => y.seat === x.seat[0] + (+x.seat.slice(1) + (+x.seat.slice(1) % 2 ? 1 : -1))),
        ),
        "Phải trả cả cặp ghế đôi.",
      );
      const keep = lines.filter((x) => x.seat).map((x) => x.seat);
      const amount = sumLines(removed),
        newCode = "CV" + crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
      check(amount === b.amount, "Kiểm tra lại trị giá các ghế trả.");
      steps = [
        q(
          "UPDATE bookings SET seats=?,lines=?,code=?,total=total-?,released_amount=released_amount+? WHERE id=? AND code=? AND total=?",
          JSON.stringify(keep),
          JSON.stringify(lines),
          newCode,
          amount,
          amount,
          t,
          b.code,
          order.total,
        ),
      ];
      for (const x of removed) {
        const key = id + ":" + x.seat;
        steps.push(
          q("INSERT INTO seat_returns VALUES(?,?,?,?,?,?)", key, t, b.code, x.seat, x.amount, now),
          q(
            "INSERT INTO membership_rewards(id,user_id,reward_key,name,type,points_cost,code,status,created_at,face_value,valid_until) VALUES(?,?,'movie-ticket',?,'ticket',0,?,'available',?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+90 days'))",
            key,
            order.userId,
            "Vé bồi hoàn " + x.amount + " đ",
            "CVR" + crypto.randomUUID().replaceAll("-", "").toUpperCase(),
            now,
            x.amount,
          ),
          q("DELETE FROM booked_seats WHERE booking_id=? AND seat=?", t, x.seat),
          q("DELETE FROM admissions WHERE booking=? AND seat=?", t, x.seat),
        );
      }
      break;
    }
    case "refund": {
      const order = await own(u, t);
      check(policy.refund && reason.length >= 3 && order.code === b.code);
      steps = [
        q(
          `INSERT INTO refunds(id,booking,amount,kind,state,author,created)
 SELECT ?,b.id,b.total,'full','requested',?,? FROM bookings b JOIN live_screenings s ON b.showtime_id=s.id
 WHERE b.id=? AND b.code=? AND b.status='paid' AND total>0 AND paid_at IS NOT NULL AND food_state='waiting' AND released_amount=0 AND discount_amount=0 AND json_extract((SELECT value FROM metadata WHERE key='policy'),'$.refund')=1 AND delivered_at IS NULL
 AND julianday(start_time)>=julianday('now',?) AND NOT EXISTS(SELECT 1 FROM admissions WHERE booking=b.id AND entered IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM swaps WHERE booking=b.id AND state IN('held','done'))`,
          id,
          u.id,
          now,
          t,
          b.code,
          u.role === "admin" ? "+30 minutes" : "+60 minutes",
        ),
      ];
      break;
    }
    case "review":
      demand(u, "approve");
      check(reason.length >= 3 && typeof b.approve === "boolean");
      steps = [
        q(
          "UPDATE refunds SET approved=?,state=? WHERE id=? AND state='requested' AND author!=? AND (kind='full' OR ?)",
          u.id,
          b.approve ? "due" : "rejected",
          t,
          u.id,
          +!!b.approve,
        ),
      ];
      break;
    case "pay":
      demand(u, "finance");
      check(
        ["paid", "failed", "reconcile"].includes(b.state) &&
          ["cash", "bank"].includes(b.method) &&
          reason.length >= 3,
      );
      steps = [
        q(
          "UPDATE refunds SET state=?,method=?,document=?,paid=? WHERE id=? AND state IN('due','failed','reconcile') AND amount=?",
          b.state,
          b.method,
          b.state === "paid" ? stringField(b.document, "Chứng từ", 6, 100).toUpperCase() : null,
          b.state === "paid" ? now : null,
          t,
          num(b.amount, 1),
        ),
      ];
      break;
    case "print": {
      demand(u, "sales");
      const order = await own(u, t);
      check(order.code === b.code);
      const parts = b.part === "all" ? order.admissions.map((x) => x.id) : [str(b.part)];
      for (const part of parts) {
        check(part === "receipt" || order.admissions.some((x) => x.id === part && !x.entered));
        const reprint = !!(await q("SELECT 1 FROM prints WHERE code=? AND part=?", b.code, part).first());
        if (reprint) {
          demand(u, "reprint");
          result.reprint = true;
        }
        steps.push(
          q(
            `INSERT INTO prints SELECT ?,b.id,b.code,?,?,?,? FROM bookings b JOIN live_screenings s ON s.id=b.showtime_id WHERE b.id=? AND b.code=? AND b.status IN('paid','checked_in') AND (?='receipt' OR (julianday(s.start_time)>=julianday('now','-30 minutes') AND EXISTS(SELECT 1 FROM admissions WHERE booking=b.id AND id=? AND entered IS NULL)))`,
            crypto.randomUUID(),
            part,
            u.id,
            now,
            +reprint,
            t,
            b.code,
            part,
            part,
          ),
        );
      }
      result.order = order;
      break;
    }
    case "swap": {
      const order = await own(u, t);
      check(
        policy.exchange &&
          order.code === b.code &&
          order.status === "paid" &&
          !order.discountAmount &&
          !order.deliveredAt &&
          order.foodState === "waiting" &&
          !order.admissions.some((x) => x.entered) &&
          order.lines,
      );
      const show = await q(
        "SELECT s.id,s.room_id roomId,s.price,s.start_time startTime FROM live_screenings s JOIN live_screenings o ON o.movie_id=s.movie_id WHERE s.id=? AND o.id=? AND s.age_rating!='C'",
        str(b.show),
        order.showtimeId,
      ).first();
      check(
        show &&
          (policy.across || show.id === order.showtimeId) &&
          Math.min(Date.parse(order.startTime), Date.parse(show.startTime)) >=
            Date.now() + policy.minutes * 60000,
      );
      check(Array.isArray(b.seats) && b.seats.length === order.seats.length);
      const kept =
        show.id === order.showtimeId ? order.lines.filter((x) => x.seat && b.seats.includes(x.seat)) : [];
      const added = b.seats.filter((s) => !kept.some((x) => x.seat === s));
      check(added.length && new Set(b.seats).size === b.seats.length, "Chọn ghế mới khác ghế cũ.");
      check(
        kept.every(
          (x) =>
            x.grade !== "pair" ||
            kept.some((y) => y.seat === x.seat[0] + (+x.seat.slice(1) + (+x.seat.slice(1) % 2 ? 1 : -1))),
        ),
        "Giữ hoặc đổi cả cặp ghế đôi.",
      );
      const cfg = await read(db, "tariff"),
        lines = [
          ...kept,
          ...quote(cfg, show, added).map((line) => ({ ...line, discount: 0 })),
          ...order.lines.filter((x) => !x.seat),
        ];
      if (policy.fee) lines.push({ name: "Phí đổi", amount: policy.fee, discount: 0 });
      const delta = sumLines(lines) - order.total;
      check(
        !delta || (delta < 0 ? policy.refund : paymentConfiguration(getEnv()).configured),
        "Chưa bật hoàn chênh lệch hoặc SePay thu thêm.",
      );
      const hold = await replaceSeatHold(u, show.id, { holdToken: id, seats: added });
      const code = "CV" + crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase();
      const deadline = Math.min(
        hold.expiresAt,
        Math.min(Date.parse(order.startTime), Date.parse(show.startTime)) - policy.minutes * 60000,
      );
      steps = [
        q(
          `INSERT INTO swaps(id,booking,actor,old_code,old_seats,old_show,old_lines,old_total,new_code,seats,show,lines,delta,fee,deadline,state)
 SELECT ?,id,?,code,seats,showtime_id,lines,total,?,?,?,?,?,?,?,'held' FROM bookings WHERE id=? AND code=? AND status='paid' AND delivered_at IS NULL AND food_state='waiting'
 AND (SELECT count(*) FROM swaps WHERE booking=? AND state='done')<? AND NOT EXISTS(SELECT 1 FROM refunds WHERE booking=? AND state='requested')
 AND NOT EXISTS(SELECT 1 FROM admissions WHERE booking=? AND entered IS NOT NULL)
 AND ? IS (SELECT json_extract(value,'$.id') FROM metadata WHERE key='tariff')`,
          id,
          u.id,
          code,
          JSON.stringify(b.seats),
          show.id,
          JSON.stringify(lines),
          delta,
          policy.fee,
          deadline,
          t,
          b.code,
          t,
          policy.limit,
          t,
          t,
          cfg.id ?? null,
        ),
      ];
      result = { delta, deadline, code, fee: policy.fee };
      break;
    }
    case "commit":
    case "drop": {
      await own(u, t);
      const key = str(b.swap);
      steps = [
        a === "drop"
          ? q("UPDATE swaps SET state='void' WHERE id=? AND booking=? AND state='held'", key, t)
          : q(
              `UPDATE swaps SET state='done',completed=?,transfer=(SELECT transaction_id FROM payment_events WHERE code=swaps.new_code AND outcome='exchange_received' AND amount=delta LIMIT 1)
 WHERE id=? AND booking=? AND state='held' AND (delta<=0 OR EXISTS(SELECT 1 FROM payment_events WHERE code=swaps.new_code AND outcome='exchange_received' AND amount=delta))`,
              now,
              key,
              t,
            ),
      ];
      if (a === "drop") steps.push(q("DELETE FROM seat_hold_sessions WHERE id=? AND changes()=1", key));
      break;
    }
    default:
      steps = counterSteps({
        a,
        b,
        id,
        t,
        u,
        reason,
        now,
        q,
        str,
        num,
        check,
        demand,
        day: (value) => z.string().date().safeParse(value).success,
      });
      if (!steps) throw new HttpError(400, "Thao tác không hợp lệ.");
  }
  try {
    const guarded = steps.flatMap((step, i) =>
      i === 0 || a === "print"
        ? [
            step,
            q(
              "INSERT INTO actions(id,actor,kind,target,reason,stamp,fingerprint) SELECT ?,?,iif(changes()>0,?,NULL),?,?,?,?",
              i ? crypto.randomUUID() : id,
              u.id,
              a,
              t,
              reason,
              now,
              fingerprint,
            ),
          ]
        : [step],
    );
    const writes = await db.batch(guarded);
    check(writes[0].meta.changes, "Yêu cầu không còn hợp lệ. Kiểm tra trạng thái và số tiền.");
  } catch (e) {
    if (a === "swap" && !(await q("SELECT 1 FROM swaps WHERE id=?", id).first()))
      await releaseSeatHold(u, b.show, id);
    throw e;
  }
  return Response.json({ ...result, ok: true });
});

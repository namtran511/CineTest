import { can, duties } from "../duties.js";
import { ledgerSummary } from "./ledger.js";

export async function counterInfo(user, list) {
  const stock = can(user, "stock"),
    sales = can(user, "sales"),
    manager = can(user, "shift");
  return {
    suppliers: stock ? await list("SELECT * FROM suppliers ORDER BY name") : [],
    lots: stock
      ? await list(
          `SELECT l.*,s.name,CAST(julianday(expiry)-julianday(date('now','+7 hours')) AS INTEGER) days FROM lots l JOIN suppliers s ON s.id=l.supplier WHERE remaining>0 ORDER BY expiry,l.id LIMIT 200`,
        )
      : [],
    selling: sales && (await list("SELECT 1 FROM selling WHERE worker=?", user.id)).length > 0,
    foodOrders: sales
      ? await list("SELECT * FROM counter_orders WHERE worker=? ORDER BY stamp DESC LIMIT 15", user.id)
      : [],
    hours: await list(
      `SELECT a.*,u.name,r.duty,r.start,r.finish FROM attendance a JOIN users u ON u.id=a.worker JOIN roster r ON r.id=a.plan WHERE ? OR a.worker=? ORDER BY departure IS NULL DESC,arrival DESC LIMIT 80`,
      +manager,
      user.id,
    ),
    handovers: await list(
      `SELECT h.*,u.name,c.counted,c.closed_at FROM handovers h JOIN cash_closures c ON c.id=h.closure JOIN users u ON c.seller_id=u.id WHERE h.recipient=? OR c.seller_id=? OR ? ORDER BY accepted IS NULL DESC,c.closed_at DESC LIMIT 40`,
      user.id,
      user.id,
      +manager,
    ),
    lastClose: sales
      ? await list(
          "SELECT id,closed_at,counted FROM cash_closures WHERE seller_id=? ORDER BY closed_at DESC LIMIT 1",
          user.id,
        )
      : [],
    days: can(user, "finance") ? await list("SELECT * FROM daily_closes ORDER BY day DESC LIMIT 15") : [],
    performance: manager
      ? await list(`SELECT u.name,
    (SELECT count(*) FROM bookings b WHERE b.seller_id=u.id AND b.paid_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days') AND b.status IN('paid','checked_in')) orders,
    (SELECT count(*) FROM admissions a WHERE a.agent=u.id AND a.entered>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')) entries,
    (SELECT coalesce(sum(total),0) FROM counter_orders o WHERE o.worker=u.id AND o.stamp>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')) retail
    FROM users u WHERE role IN('staff','admin') AND deleted_at IS NULL ORDER BY orders DESC LIMIT 100`)
      : [],
  };
}

// Return statements for the same atomic batch as the request key and audit event.
export function counterSteps({ a, b, id, t, u, reason, now, q, str, num, check, demand, day }) {
  switch (a) {
    case "clockIn":
      demand(u, ...Object.keys(duties));
      return [
        q(
          `INSERT INTO attendance SELECT id,worker,?,NULL FROM roster WHERE id=? AND worker=? AND duty!='sales'
        AND start<=? AND finish>? AND EXISTS(SELECT 1 FROM users u,json_each(u.duties) j WHERE u.id=roster.worker AND j.value=roster.duty)`,
          now,
          t,
          u.id,
          now,
          now,
        ),
      ];
    case "clockOut":
      return [
        q(
          "UPDATE attendance SET departure=? WHERE plan=? AND worker=? AND departure IS NULL AND NOT EXISTS(SELECT 1 FROM till WHERE plan=? AND closure IS NULL)",
          now,
          t,
          u.id,
          t,
        ),
      ];
    case "handover":
      demand(u, "sales");
      return [
        q(
          `INSERT INTO handovers SELECT c.id,u.id,?,NULL FROM cash_closures c JOIN users u ON u.email=?
        WHERE c.id=? AND c.seller_id=? AND u.id!=? AND u.deleted_at IS NULL AND u.role IN('staff','admin')`,
          str(reason),
          str(b.email).toLowerCase(),
          t,
          u.id,
          u.id,
        ),
      ];
    case "accept":
      return [
        q(
          "UPDATE handovers SET accepted=? WHERE closure=? AND recipient=? AND accepted IS NULL",
          now,
          t,
          u.id,
        ),
      ];
    case "supplier":
      demand(u, "stock");
      return [q("INSERT INTO suppliers VALUES(?,?,?)", id, str(b.name), str(b.contact))];
    case "lot":
      demand(u, "stock");
      check(day(b.expiry), "Hạn dùng không hợp lệ.");
      return [
        q(
          "INSERT INTO lots VALUES(?,?,?,?,?,?,?,?,?,?)",
          id,
          str(b.supplier),
          str(t),
          str(b.label),
          b.expiry,
          now,
          num(b.qty, 1, 1000000),
          num(b.cost, 0, 10000000),
          b.qty,
          u.id,
        ),
      ];
    case "dispose":
      demand(u, "stock");
      return [q("INSERT INTO disposals VALUES(?,?,?,?)", t, num(b.qty, 1), u.id, now)];
    case "retail":
      demand(u, "sales");
      return [
        q(
          "INSERT INTO counter_orders SELECT ?,?,id,name,?,price*?,? FROM combos WHERE id=? AND price*?=?",
          id,
          u.id,
          num(b.qty, 1, 20),
          b.qty,
          now,
          t,
          b.qty,
          num(b.total),
        ),
      ];
    case "closeDay": {
      demand(u);
      check(day(t));
      const from = new Date(t + "T00:00:00+07:00");
      return [
        q(
          `INSERT INTO daily_closes SELECT ?,?,?,json_object('received',collected,'returned',returned,'cost',cost,'expenses',expenses,'pending',pending,'unmatched',unmatched,'gaps',gaps),?
       FROM (${ledgerSummary}) WHERE unapproved=0 AND unmatched=0 AND missing=0`,
          t,
          u.id,
          now,
          str(reason),
          from.toISOString(),
          new Date(+from + 86400000).toISOString(),
        ),
      ];
    }
    default:
      return null;
  }
}

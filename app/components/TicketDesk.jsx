"use client";
import SeatChanges from "./SeatChanges";
import { useState, useEffect } from "react";
import { createPortal, flushSync } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { can } from "@/lib/duties";
import { work, Form, states, money, when } from "./Work";
function Receipt({ order: b, part, width, reprint }) {
  return createPortal(
    <div className="paper" style={{ width: width - 8 + "mm" }}>
      <style>
        {
          "@media print{@page{margin:3mm}body>*:not(.paper){display:none!important}body{background:white!important;overflow:visible!important}.paper{display:block!important}}"
        }
      </style>
      {part === "receipt" ? (
        <section>
          <h3>CineStar · Biên nhận thanh toán</h3>
          {reprint && <b>Bản in lại</b>}
          <p>
            {b.movieTitle} · {b.code}
          </p>
          {b.lines?.map((l, i) => (
            <p key={i}>
              {l.seat || l.name} {l.qty && "× " + l.qty} · {money(l.amount)}{" "}
              {l.discount > 0 && " − " + money(l.discount)}
            </p>
          ))}
          {!b.lines && (
            <p>
              Ghế {b.seats.join(", ")} · {b.combos.map((x) => (x.name || x.id) + " × " + x.qty).join(", ")}
            </p>
          )}
          <p>Ưu đãi {money(b.discountAmount)}</p>
          <strong>Tổng {money(b.total)}</strong>
          <p>
            {b.paymentMethod} · {b.transaction || b.code}
          </p>
          <p>Không thay thế hóa đơn điện tử.</p>
        </section>
      ) : (
        b.admissions
          .filter((x) => part === "all" || x.id === part)
          .map((x) => (
            <section key={x.id}>
              <h3>CineStar · Vé vào rạp</h3>
              {reprint && <b>Bản in lại</b>}
              <p>
                {b.movieTitle} · {b.age}
              </p>
              {when(b.startTime)}
              <h3>
                {b.roomName} · Ghế {x.seat}
              </h3>
              <QRCodeSVG value={x.id} size={130} marginSize={4} />
              <p>{x.id}</p>
            </section>
          ))
      )}
    </div>,
    document.body,
  );
}
export default function TicketDesk({ booking: b, user, data, refresh, scan, now, cancel }) {
  const [info, set] = useState(null),
    [error, report] = useState(""),
    [paper, print] = useState(null);
  const sales = can(user, "sales"),
    gate = can(user, "gate"),
    customer = user.role === "user";
  const read = () =>
    work(null, "?booking=" + encodeURIComponent(b.id))
      .then(set)
      .catch((e) => report(e.message));
  const send = (action) => async (v, key) => {
    const r = await work({ ...v, key, target: b.id, code: b.code, action });
    await read();
    if (action !== "swap" && action !== "refund") await refresh();
    return r;
  };
  useEffect(() => {
    if (!info?.swap) return;
    const timer = setInterval(
      async () => {
        try {
          const next = await work(null, "?booking=" + encodeURIComponent(b.id));
          set(next);
          if (!next.swap) await refresh();
        } catch (e) {
          report(e.message);
        }
      },
      info.swap.delta > 0 ? 5000 : 15000,
    );
    return () => clearInterval(timer);
  }, [info?.swap, b.id, refresh]);
  const pending = b.admissions.filter((x) => !x.entered),
    show = data.showtimes.find((x) => x.id === b.showtimeId),
    swap = info?.swap,
    p = info?.policy;
  return (
    <details
      className="work"
      onToggle={(e) => {
        if (e.currentTarget.open && (sales || customer)) read();
      }}
    >
      <summary>
        Quản lý vé · Đã vào {b.admissions.length - pending.length}/{b.admissions.length}
      </summary>
      {b.releasedAmount > 0 && <p>Đã trả ghế · {money(b.releasedAmount)} bồi hoàn bằng vé</p>}
      {b.finished && <p>Suất đã kết thúc · {pending.length} ghế vắng mặt</p>}
      {b.combos.length > 0 && (
        <p>
          Combo ·{" "}
          {b.deliveredAt
            ? "Đã giao"
            : b.status === "cancelled"
              ? "Đã hủy"
              : {
                  waiting: "Chờ chuẩn bị",
                  preparing: "Đang làm",
                  ready: "Chờ nhận",
                  waste: "Không nhận, đã ghi hao hụt",
                  unclaimed: "Không nhận, đã nhả kho",
                }[b.foodState]}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {b.admissions.map((x) => (
        <p key={x.id}>
          <b>{x.seat}</b> ·{" "}
          {x.entered
            ? "Đã vào " +
              (x.entered === "legacy" ? "(dữ liệu cũ)" : when(x.entered) + " · " + (x.agent || ""))
            : b.finished
              ? "Vắng mặt"
              : "Chưa vào"}{" "}
          {b.status === "paid" && !b.finished && !x.entered && x.id && (
            <span>
              {x.id}
              {customer && <QRCodeSVG size={96} value={x.id} marginSize={4} />}
            </span>
          )}
        </p>
      ))}
      {gate && !b.finished && b.status === "paid" && (
        <Form
          title={"Xác nhận từng người đủ điều kiện " + b.age}
          submit="Soát ghế đã chọn"
          save={async (v, k, f) => {
            const r = await fetch("/api/bookings/" + b.id, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "checkin", code: b.code, tickets: f.getAll("seat") }),
            });
            const d = await r.json();
            if (!r.ok) throw Error(d.error);
            await refresh(d.booking);
          }}
        >
          {pending.map((x) => (
            <label key={x.id}>
              <input type="checkbox" name="seat" defaultChecked={x.id === scan} value={x.id} />
              {x.seat}
            </label>
          ))}
        </Form>
      )}
      {sales && ["paid", "checked_in"].includes(b.status) && (
        <Form
          title="In vé hoặc biên nhận"
          submit="Xem bản in"
          save={async (v, key) => {
            const result = await work({ action: "print", key, target: b.id, code: b.code, part: v.part });
            if (result.order) {
              flushSync(() => print({ ...result, ...v }));
              window.print();
              print(null);
            }
            return result;
          }}
        >
          <label>
            Khổ giấy
            <select name="width">
              <option>80</option>
              <option>58</option>
            </select>
          </label>
          <label>
            Nội dung
            <select name="part">
              <option value="receipt">Biên nhận thanh toán</option>
              {pending.length === b.seats.length && <option value="all">Cả đơn</option>}
              {pending.map((x) => (
                <option key={x.id} value={x.id}>
                  Ghế {x.seat}
                </option>
              ))}
            </select>
          </label>
        </Form>
      )}
      {paper && <Receipt {...paper} />}
      {(customer || sales) && (
        <>
          <p>
            Giá trị đơn {money(b.total)} · Giảm {money(b.discountAmount)} · Điểm dùng {b.pointsSpent} ·{" "}
            {b.deliveredAt ? "Đã giao hàng" : "Chưa giao hàng"}
          </p>
          {b.lines?.map((x, i) => (
            <p key={i}>
              {x.seat || x.name} · {money(x.amount - (x.discount || 0))}
            </p>
          ))}
          {info && (
            <p>
              Đã hoàn{" "}
              {money(info.refunds.filter((r) => r.state === "paid").reduce((n, r) => n + r.amount, 0))} · Điểm
              đã nhận {b.pointsEarned}
            </p>
          )}
          {info?.refunds.map((r) => (
            <p key={r.id}>
              {{ full: "Toàn đơn", difference: "Chênh lệch", combo: "Combo" }[r.kind]} · {r.id} ·{" "}
              {states[r.state]} · {money(r.amount)}
            </p>
          ))}
          {info?.refunds
            .filter((r) => r.kind === "full" && r.state === "requested")
            .map((r) => (
              <Form
                key={r.id}
                title="Đang chờ duyệt hoàn tiền · vé tạm khóa đến 30 phút trước suất"
                submit="Rút yêu cầu"
                save={(_, k) => send("withdraw")({ request: r.id }, k)}
              />
            ))}
          {customer &&
            cancel &&
            info &&
            !swap &&
            b.status === "paid" &&
            !b.deliveredAt &&
            b.foodState === "waiting" &&
            pending.length === b.seats.length &&
            !info.refunds.some((r) => r.state === "requested" && r.kind === "full") &&
            Date.parse(b.startTime) >= now + 3600000 && (
              <button type="button" onClick={cancel}>
                Hủy toàn đơn · nhận vé bồi hoàn
              </button>
            )}
          {swap ? (
            <>
              <p>
                Đổi sang {when(data.showtimes.find((s) => s.id === swap.show)?.startTime)} ·{" "}
                {JSON.parse(swap.seats).join(", ")} · Chênh lệch gồm phí {money(swap.delta)} · Phí{" "}
                {money(swap.fee)} · Hạn {when(swap.deadline)}
              </p>
              {swap.payment && (
                <p>
                  Chuyển {money(swap.delta)} đến {swap.payment.bank} {swap.payment.account} · Nội dung{" "}
                  {swap.new_code}. Hệ thống tự đổi khi nhận đúng tiền trước hạn. Nếu quá hạn, liên hệ quầy để
                  đối soát.
                </p>
              )}
              {["commit", "drop"].map((a) => (
                <Form
                  key={a}
                  title={a === "commit" ? "Xác nhận đổi vé" : "Nhả ghế mới"}
                  save={(v, k) => send(a)({ swap: swap.id }, k)}
                />
              ))}
            </>
          ) : (
            info &&
            show &&
            b.status === "paid" &&
            !b.deliveredAt &&
            b.foodState === "waiting" &&
            !b.discountAmount &&
            pending.length === b.seats.length && (
              <>
                {b.lines && !info.refunds.some((r) => r.state === "requested") && (
                  <SeatChanges
                    key={b.code}
                    order={b}
                    data={data}
                    policy={p}
                    now={now}
                    exchanges={info.exchanges}
                    send={send}
                  />
                )}
                {p?.refund &&
                  !info.exchanges &&
                  !b.releasedAmount &&
                  Date.parse(b.startTime) >=
                    (now ?? info.b.serverNow) + (user.role === "admin" ? 30 : 60) * 60000 &&
                  b.total > 0 &&
                  !info.refunds.some((r) => !["withdrawn", "expired", "rejected"].includes(r.state)) && (
                    <Form
                      title={
                        "Yêu cầu hoàn " + money(b.total) + " thay cho " + b.seats.length + " vé bồi thường"
                      }
                      save={send("refund")}
                    >
                      <label>
                        Lý do
                        <input required name="reason" minLength={3} />
                      </label>
                    </Form>
                  )}
              </>
            )
          )}
        </>
      )}
    </details>
  );
}

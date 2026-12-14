"use client";
import { useState } from "react";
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
export default function TicketDesk({ booking: b, user, data, refresh }) {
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
        Chi tiết từng ghế · Đã vào {b.admissions.length - pending.length}/{b.admissions.length}
      </summary>
      {error && <p role="alert">{error}</p>}
      {b.admissions.map((x) => (
        <p key={x.id}>
          <b>{x.seat}</b> ·{" "}
          {x.entered
            ? "Đã vào " +
              (x.entered === "legacy" ? "(dữ liệu cũ)" : when(x.entered) + " · " + (x.agent || ""))
            : "Chưa vào"}{" "}
          {b.status === "paid" && !x.entered && x.id && (
            <span>
              {x.id}
              {customer && <QRCodeSVG size={96} value={x.id} marginSize={4} />}
            </span>
          )}
        </p>
      ))}
      {gate && b.status === "paid" && (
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
              <input type="checkbox" name="seat" value={x.id} />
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
              {r.id} · {states[r.state]} · {money(r.amount)}
            </p>
          ))}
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
                  {swap.new_code}. Sau khi chuyển, xác nhận đổi trước hạn. Nếu quá hạn, liên hệ đối soát.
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
            show &&
            b.status === "paid" &&
            !b.deliveredAt &&
            !b.discountAmount &&
            pending.length === b.seats.length && (
              <>
                {p?.exchange && b.lines && !info.refunds.some((r) => r.state === "requested") && (
                  <Form
                    title={"Đổi cả đơn trước " + p.minutes + " phút · phí " + money(p.fee)}
                    submit="Giữ ghế và xem chênh lệch"
                    save={(v, k) =>
                      send("swap")({ ...v, seats: v.seats.toUpperCase().trim().split(/[, ]+/) }, k)
                    }
                  >
                    <label>
                      Suất mới
                      <select name="show" defaultValue={show.id}>
                        {data.showtimes
                          .filter((x) => x.movieId === show.movieId && (p.across || x.id === show.id))
                          .map((x) => (
                            <option key={x.id} value={x.id}>
                              {when(x.startTime)} · {data.rooms.find((y) => y.id === x.roomId)?.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Ghế mới, cách nhau bằng dấu phẩy
                      <input name="seats" required placeholder="A1,A2" />
                    </label>
                  </Form>
                )}
                {p?.refund && b.total > 0 && !info.refunds.some((r) => r.state !== "rejected") && (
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

"use client";
import { useEffect, useState } from "react";
import { pair, quote, seatTitle, sumLines } from "@/lib/pricing";
import { Form, money, when } from "./Work";

export default function SeatChanges({ order: b, data, policy: p, exchanges, send, now = b.serverNow }) {
  const [target, setTarget] = useState(b.showtimeId),
    [snapshot, setSnapshot] = useState(null),
    [selected, select] = useState(b.seats),
    [returns, choose] = useState([]);
  const current = data.showtimes.find((s) => s.id === b.showtimeId);
  const show = data.showtimes.find((s) => s.id === target);
  const room = data.rooms.find((r) => r.id === show?.roomId);
  const same = target === b.showtimeId;
  const cutoff = now + p.minutes * 60000;
  const exchange = p.exchange && exchanges < p.limit && Date.parse(b.startTime) >= cutoff;
  useEffect(() => {
    if (!exchange) return;
    const controller = new AbortController();
    fetch("/api/showtimes/" + encodeURIComponent(target) + "/seats", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (r) => {
        const v = await r.json();
        if (!r.ok) throw Error(v.error);
        return v;
      })
      .then((v) => setSnapshot({ ...v, target }))
      .catch((e) => {
        if (!controller.signal.aborted) setSnapshot({ error: e.message, target });
      });
    return () => controller.abort();
  }, [target, exchange]);
  const returned = sumLines(b.lines.filter((x) => returns.includes(x.seat)));
  const removed = b.lines.filter((x) => x.seat && (!same || !selected.includes(x.seat)));
  const added = selected.filter((s) => !same || !b.seats.includes(s));
  const change = sumLines(quote(data.tariff, show, added)) - sumLines(removed) + p.fee;
  const toggle = (seat) => {
    const other = pair(data.tariff, show, seat);
    const group = other ? [seat, other] : [seat];
    select(
      selected.includes(seat)
        ? selected.filter((s) => !group.includes(s))
        : [...new Set([...selected, ...group])],
    );
  };
  const blocked = (s) =>
    snapshot?.held?.includes(s) ||
    snapshot?.blocked?.includes(s) ||
    (snapshot?.occupied?.includes(s) && !(same && b.seats.includes(s)));
  return (
    <>
      {b.seats.length > 1 && !b.walkIn && !exchanges && Date.parse(b.startTime) >= now + 3600000 && (
        <details>
          <summary>Trả một phần vé</summary>
          <p>
            Giữ ít nhất một ghế. Vé bồi hoàn có hạn 90 ngày. Combo giữ nguyên. Đơn còn lại không áp dụng hoàn
            tiền toàn đơn.
          </p>
          <Form
            title={"Trả ghế · nhận vé bồi hoàn trị giá " + money(returned)}
            save={(_, key) => send("trim")({ seats: returns, amount: returned }, key)}
          >
            {b.seats.map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  value={s}
                  name="seat"
                  checked={returns.includes(s)}
                  onChange={(e) =>
                    choose(e.target.checked ? [...returns, s] : returns.filter((x) => x !== s))
                  }
                />
                {s}
              </label>
            ))}
          </Form>
        </details>
      )}
      {exchange && current && room && (
        <details>
          <summary>Đổi ghế hoặc suất · phí {money(p.fee)}</summary>
          <p>
            Bỏ chọn ghế cũ rồi chọn ghế thay thế. Khi đổi suất, chọn lại đủ {b.seats.length} ghế. Cần hoàn tất
            trước giờ chiếu {p.minutes} phút.
          </p>
          <label>
            Suất chiếu
            <select
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                select(e.target.value === b.showtimeId ? b.seats : []);
              }}
            >
              {data.showtimes
                .filter(
                  (s) =>
                    s.movieId === current.movieId &&
                    (p.across || s.id === current.id) &&
                    Date.parse(s.startTime) >= cutoff,
                )
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {when(s.startTime)} · {data.rooms.find((r) => r.id === s.roomId)?.name}
                  </option>
                ))}
            </select>
          </label>
          {snapshot?.target !== target ? (
            <p>Đang tải ghế…</p>
          ) : snapshot.error ? (
            <p role="alert">{snapshot.error}</p>
          ) : (
            <>
              <div className="change-map">
                <strong>Màn hình</strong>
                {Array.from({ length: room.rows }, (_, i) => (
                  <div key={i}>
                    {Array.from({ length: room.cols }, (_, j) => {
                      const seat = String.fromCharCode(65 + i) + (j + 1),
                        other = pair(data.tariff, show, seat);
                      const label = seatTitle(data.tariff, show, seat);
                      return (
                        <button
                          type="button"
                          title={label}
                          aria-label={label}
                          key={seat}
                          aria-pressed={selected.includes(seat)}
                          disabled={blocked(seat) || Boolean(other && blocked(other))}
                          onClick={() => toggle(seat)}
                        >
                          {seat}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p aria-live="polite">
                Đã chọn {selected.length}/{b.seats.length} · {selected.join(", ")}
              </p>
              {quote(data.tariff, show, added).map((x) => (
                <small key={x.seat}>
                  {seatTitle(data.tariff, show, x.seat)}
                  <br />
                </small>
              ))}
              {added.length > 0 && selected.length === b.seats.length && (
                <Form
                  title={
                    "Dự kiến " +
                    (change < 0 ? "nhận lại " : "trả thêm ") +
                    money(Math.abs(change)) +
                    " (đã gồm phí)"
                  }
                  submit="Giữ ghế và kiểm tra giá"
                  save={(_, key) => send("swap")({ show: target, seats: selected }, key)}
                >
                  <input type="hidden" name="selection" value={selected.join(", ")} />
                </Form>
              )}
            </>
          )}
        </details>
      )}
    </>
  );
}

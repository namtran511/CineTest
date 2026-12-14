"use client";
import { useEffect, useState } from "react";
import { duties } from "@/lib/duties";
import { coverageGaps, localDay, midnightOf, weekOf } from "@/lib/roster";

const time = (ms) => new Date(ms + 25200000).toISOString().slice(11, 16);
const at = (d, h) => Date.parse(d + "T" + h + ":00+07:00");
export default function WeekRoster({ manager, info, load, children }) {
  const [date, select] = useState(() => localDay()),
    [duty, choose] = useState("sales"),
    [opening, open] = useState("09:00"),
    [closing, close] = useState("23:00"),
    [result, setResult] = useState(null);
  const days = weekOf(date),
    monday = days[0],
    min = info.policy.minimum || 1;
  useEffect(() => {
    let live = true;
    load(null, "?week=" + monday)
      .then(({ roster }) => {
        if (live) setResult({ monday, info, roster });
      })
      .catch((e) => {
        if (live) setResult({ monday, info, error: e.message });
      });
    return () => {
      live = false;
    };
  }, [info, monday, load]);
  const ready = result?.monday === monday && result.info === info;
  const change = (n) => select(localDay(midnightOf(date, n)));
  return (
    <section className="week-roster">
      <div className="week-controls">
        <button onClick={() => change(-7)}>Tuần trước</button>
        <label>
          Ngày trong tuần
          <input
            type="date"
            value={date}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid) select(e.target.value);
            }}
            min="1901-01-01"
            max="9998-12-31"
          />
        </label>
        <button onClick={() => change(7)}>Tuần sau</button>
        <button onClick={() => select(localDay())}>Hôm nay</button>
      </div>
      {manager && (
        <>
          <h4>Kiểm tra định mức · {min} người mỗi vị trí</h4>
          <div className="week-controls">
            <label>
              Vị trí
              <select value={duty} onChange={(e) => choose(e.target.value)}>
                {Object.entries(duties).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Từ giờ
              <input type="time" value={opening} onChange={(e) => open(e.target.value)} />
            </label>
            <label>
              Đến giờ
              <input type="time" value={closing} onChange={(e) => close(e.target.value)} />
            </label>
          </div>
          <p>
            Chỉ kiểm tra trong giờ đã chọn. Giờ kết thúc sớm hơn hoặc bằng giờ bắt đầu được tính sang hôm sau.
          </p>
        </>
      )}
      {!ready ? (
        <p role="status">Đang tải lịch…</p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : (
        days.map((d, i) => {
          const rows = result.roster.filter(
            (x) => Date.parse(x.start) < midnightOf(d, 1) && Date.parse(x.finish) > midnightOf(d),
          );
          const gaps =
            manager && opening && closing
              ? coverageGaps(
                  result.roster,
                  duty,
                  min,
                  at(d, opening),
                  at(d, closing) + (closing <= opening ? 86400000 : 0),
                )
              : [];
          return (
            <details key={d} open={d === date}>
              <summary>
                {i === 6 ? "Chủ nhật" : "Thứ " + (i + 2)} · {d.split("-").reverse().join("/")} · {rows.length}{" "}
                ca{" "}
                {gaps.length > 0 &&
                  " · Thiếu " + duties[duty].toLowerCase() + " trong " + gaps.length + " khoảng"}
              </summary>
              {gaps.map((g) => (
                <p key={g.from}>
                  Thiếu {min - g.count} người từ {time(g.from)}
                  {localDay(g.from) !== d ? " hôm sau" : ""} đến {time(g.to)}
                  {localDay(g.to) !== d ? " hôm sau" : ""}
                </p>
              ))}
              {!rows.length && <p>Chưa có lịch làm việc.</p>}
              {rows.map(children)}
            </details>
          );
        })
      )}
    </section>
  );
}

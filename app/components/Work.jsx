"use client";
import { useEffect, useState, useRef } from "react";
import { can, duties } from "@/lib/duties";
import { preview } from "@/lib/schedule";
import { quote } from "@/lib/pricing";
import { operation } from "./Operations";
import "./work.css";
import Counter from "./Counter";
import WeekRoster from "./WeekRoster";
export const money = (n) => Number(n).toLocaleString("vi-VN") + " đ";
export const when = (v) => new Date(v).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
export async function work(payload, path = "") {
  const r = await fetch(
    "/api/work" + path,
    payload
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
      : { cache: "no-store" },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error);
  return data;
}
export function Form({ title, children, save, submit = "Xác nhận", details }) {
  const [msg, set] = useState(""),
    [busy, wait] = useState(false),
    pending = useRef(null);
  async function send(e) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget),
      v = Object.fromEntries(fields);
    if (!window.confirm(title + "\n" + (details || "") + Array.from(fields.values()).join(" · "))) return;
    const signature = JSON.stringify([...fields]);
    if (pending.current?.signature !== signature) pending.current = { signature, key: crypto.randomUUID() };
    wait(true);
    try {
      const res = await save(v, pending.current.key, fields);
      pending.current = null;
      set(res?.recovered ? "Yêu cầu đã được ghi nhận. Kiểm tra lịch sử." : "Đã ghi nhận.");
    } catch (error) {
      set(
        error instanceof TypeError ? "Mất kết nối. Tải lại để kiểm tra trước khi gửi tiếp." : error.message,
      );
    } finally {
      wait(false);
    }
  }
  return (
    <form onSubmit={send}>
      <h4>{title}</h4>
      {children}
      <button disabled={busy}>{busy ? "Đang xử lý…" : submit}</button>
      <output role="status">{msg}</output>
    </form>
  );
}
function Field({ label, name, type = "text", value, min = 0, optional = false, options }) {
  return (
    <label>
      {label}
      {options ? (
        <select required={!optional} name={name} defaultValue={value}>
          {Object.entries(options).map(([k, x]) => (
            <option key={k} value={k}>
              {x}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type={type}
          required={!optional}
          defaultValue={value}
          min={type === "number" ? min : undefined}
        />
      )}
    </label>
  );
}
const options = (rows) => Object.fromEntries(rows.map((x) => [x.id, x.name || x.title || x.id]));
const reason = <Field name="reason" label="Lý do" />;
export const states = {
  expired: "Hết hạn",
  withdrawn: "Đã rút",
  requested: "Chờ duyệt",
  due: "Chờ chi",
  paid: "Đã hoàn",
  failed: "Thất bại",
  reconcile: "Cần đối soát",
  rejected: "Đã từ chối",
};
export default function Work({ user, data, refresh }) {
  const [info, set] = useState(null),
    [err, report] = useState("");
  useEffect(() => {
    let live = true;
    work()
      .then((x) => {
        if (live) set(x);
      })
      .catch((e) => report(e.message));
    return () => {
      live = false;
    };
  }, [user, data]);
  if (!info) return <p role="status">{err || "Đang tải nghiệp vụ…"}</p>;
  async function send(payload) {
    const r = await work(payload);
    set(await work());
    await refresh();
    return r;
  }
  const save =
    (action, build = (v) => v) =>
    (v, key, f) =>
      send({ ...build(v, f), action, key });
  const p = info.policy,
    manager = can(user, "shift"),
    admin = user.role === "admin";
  return (
    <section className="work">
      <h2>Điều hành rạp</h2>
      <Counter info={info} user={user} data={data} save={save} />
      <details>
        <summary>Lịch làm việc & bàn giao</summary>
        {info.discrepancies.map((x) => (
          <Form
            key={x.id}
            title={
              x.name +
              " · Xác nhận lệch ca " +
              when(x.closed_at) +
              " · " +
              money(x.counted - x.expected) +
              " · " +
              x.note
            }
            save={save("sign", (v) => ({ ...v, target: x.id }))}
          >
            {reason}
          </Form>
        ))}
        {manager && (
          <Form title="Phân ca theo giờ Việt Nam" save={save("plan", (v) => ({ ...v, days: +v.days }))}>
            <Field name="target" label="Nhân viên" options={options(info.staff)} />
            <Field name="duty" label="Vị trí" options={duties} />
            <Field name="start" label="Từ" type="datetime-local" />
            <Field name="finish" label="Đến" type="datetime-local" />
            <Field
              name="days"
              label="Lặp liên tiếp từ ngày bắt đầu"
              options={{
                1: "Một ngày",
                2: "Hai ngày",
                3: "Ba ngày",
                4: "Bốn ngày",
                5: "Năm ngày",
                6: "Sáu ngày",
                7: "Cả tuần",
              }}
            />
          </Form>
        )}
        <WeekRoster info={info} manager={manager} load={work}>
          {(r) => (
            <div key={r.id}>
              <b>
                {r.name} · {duties[r.duty]}
              </b>{" "}
              {when(r.start)} – {when(r.finish)}
              {!!r.unavailable && <p>Nhân viên không còn đủ quyền, cần bố trí người thay.</p>}
              {Date.parse(r.start) > info.serverNow && (
                <Form title="Đề nghị đổi người" save={save("substitute", (v) => ({ ...v, target: r.id }))}>
                  <Field label="Email người thay" type="email" name="email" />
                </Form>
              )}
              {manager && r.substitute && (
                <Form
                  title={"Duyệt thay bằng " + options(info.staff)[r.substitute]}
                  save={save("approveShift", () => ({ worker: r.substitute, target: r.id }))}
                />
              )}
            </div>
          )}
        </WeekRoster>
        {can(user, "sales") && (
          <>
            <Form title="Biến động quỹ tiền mặt" save={save("drawer", (v) => ({ ...v, amount: +v.amount }))}>
              <Field
                name="kind"
                label="Loại"
                options={{ opening: "Đầu ca", extra: "Thu bổ sung", deposit: "Nộp bớt" }}
              />
              <Field
                name="target"
                label="Ca đang làm (khi mở)"
                optional
                options={{
                  "": "Thu/nộp hoặc admin mở quỹ",
                  ...Object.fromEntries(
                    info.roster
                      .filter((x) => x.worker === user.id && x.duty === "sales")
                      .map((x) => [x.id, when(x.start)]),
                  ),
                }}
              />
              <Field name="amount" label="Số tiền" type="number" />
              {reason}
            </Form>
            {info.till.map((x) => (
              <p key={x.id}>
                {when(x.stamp)} · {x.kind} · {money(x.amount)}
              </p>
            ))}
          </>
        )}
      </details>
      {admin && (
        <>
          <details>
            <summary>Quyền nhân viên</summary>
            {info.staff.map((s) => (
              <Form
                key={s.id}
                title={s.name}
                save={save("duties", (v, f) => ({ target: s.id, roles: f.getAll("role"), reason: v.reason }))}
              >
                {Object.entries(duties).map(([k, v]) => (
                  <label key={k}>
                    <input
                      type="checkbox"
                      name="role"
                      value={k}
                      defaultChecked={JSON.parse(s.duties).includes(k)}
                    />
                    {v}
                  </label>
                ))}
                {reason}
              </Form>
            ))}
          </details>
          <details>
            <summary>Chính sách đổi và hoàn</summary>
            <Form
              title="Chỉ áp dụng đơn nguyên giá chưa sử dụng, đổi đủ số ghế, cùng phim"
              save={save("policy", (v) => ({
                refund: !!v.refund,
                exchange: !!v.exchange,
                across: !!v.across,
                limit: +v.limit,
                minutes: +v.minutes,
                fee: +v.fee,
                minimum: +v.minimum,
              }))}
            >
              {Object.entries({
                refund: "Cho hoàn tiền",
                exchange: "Cho đổi ghế",
                across: "Cho đổi cả suất",
              }).map(([k, v]) => (
                <label key={k}>
                  <input type="checkbox" name={k} defaultChecked={p[k]} />
                  {v}
                </label>
              ))}
              <Field
                name="minutes"
                type="number"
                min={60}
                value={p.minutes ?? 60}
                label="Hạn đổi trước suất (phút)"
              />
              <Field name="limit" type="number" min={1} value={p.limit ?? 1} label="Số lần" />
              <Field name="fee" type="number" value={p.fee ?? 0} label="Phí đổi" />
              <Field
                name="minimum"
                type="number"
                min={1}
                value={p.minimum ?? 1}
                label="Định mức người mỗi vị trí"
              />
            </Form>
          </details>
          <Tariff data={data} save={save} />
          <Schedule data={data} save={save} batches={info.batches} />
        </>
      )}
      {can(user, "stock") && (
        <details>
          <summary>Kho & công thức</summary>
          {info.stock.map((x) => (
            <p key={x.id}>
              <b>{x.id}</b> · tồn {x.quantity} · giữ {x.reserved} · bán {x.available} {x.unit} · vốn{" "}
              {money(x.cost)} {x.available <= x.minimum ? " · Cần nhập" : ""}
            </p>
          ))}
          <Form
            title="Khai báo hoặc cập nhật mặt hàng"
            save={save("item", (v) => ({ ...v, cost: +v.cost, minimum: +v.minimum }))}
          >
            <Field name="target" label="Mã hàng" />
            <Field name="unit" label="Đơn vị" />
            <Field name="cost" label="Giá vốn đơn vị" type="number" />
            <Field name="minimum" label="Cảnh báo khi còn" type="number" />
          </Form>
          <Form
            title="Phiếu kho"
            save={save("move", (v) => ({
              ...v,
              qty: +v.qty,
              before: info.stock.find((x) => x.id === v.target).quantity,
            }))}
          >
            <Field name="target" label="Hàng" options={options(info.stock)} />
            <Field
              name="kind"
              label="Nghiệp vụ"
              options={{ in: "Nhập / đầu kỳ", out: "Xuất", loss: "Hao hụt", count: "Kiểm kê (tồn thực đếm)" }}
            />
            <Field name="qty" label="Số lượng" type="number" />
            {reason}
          </Form>
          <Form title="Định lượng mỗi phần" save={save("recipe", (v) => ({ ...v, qty: +v.qty }))}>
            <Field
              name="target"
              label="Combo"
              options={{ ...options(data.combos), "gift:popcorn": "Quà thành viên" }}
            />
            <Field name="item" label="Nguyên liệu" options={options(info.stock)} />
            <Field name="qty" label="Định lượng (0 để bỏ)" type="number" />
          </Form>
          {info.recipes.map((x) => (
            <p key={x.combo + x.item}>
              {options(data.combos)[x.combo] || "Quà thành viên"} · {x.item} × {x.qty}
            </p>
          ))}
          {info.movements.map((x) => (
            <p key={x.id}>
              {when(x.stamp)} · {x.item} {x.qty} · {x.reason}
            </p>
          ))}
        </details>
      )}
      {can(user, "approve", "finance") && (
        <details>
          <summary>Chi phí & hoàn tiền</summary>
          {can(user, "finance") && (
            <Form title="Lập phiếu chi" save={save("expense", (v) => ({ ...v, amount: +v.amount }))}>
              <Field name="day" type="date" label="Ngày" />
              <Field
                name="category"
                label="Loại"
                options={Object.fromEntries(
                  ["Thuê", "Nhân công", "Điện nước", "Bảo trì", "Phim", "Khác"].map((x) => [x, x]),
                )}
              />
              <Field name="amount" type="number" min={1} label="Số tiền" />
              <Field
                name="source"
                label="Nguồn"
                options={{ cash: "Tiền mặt của người duyệt", bank: "Ngân hàng" }}
              />
              <Field name="document" label="Mã chứng từ" />
              {reason}
            </Form>
          )}
          {info.expenses.map((x) => (
            <div key={x.id}>
              {when(x.stamp)} · {x.category} · {money(x.amount)} · {x.document} ·{" "}
              {x.approved ? "Đã duyệt" : "Chờ duyệt"} ·{" "}
              {x.source === "cash" ? "Quỹ người duyệt" : "Ngân hàng"} · {x.reason}
              {x.approved && !x.original && (
                <Form
                  title={"Đảo phiếu " + x.document + " · " + money(-x.amount)}
                  save={save("reverse", (v) => ({ ...v, target: x.id }))}
                >
                  <Field name="document" label="Chứng từ điều chỉnh" />
                  {reason}
                </Form>
              )}
              {!x.approved && x.author !== user.id && (
                <Form
                  title={"Duyệt chi " + money(x.amount)}
                  save={save("approveExpense", () => ({ target: x.id }))}
                />
              )}
            </div>
          ))}
          {info.refunds.map((x) => (
            <div key={x.id}>
              <b>
                {x.code} · {money(x.amount)} · {states[x.state]}
              </b>
              <p>
                Hồ sơ {x.id} · {when(x.created)} ·{" "}
                {x.reason || (x.kind === "combo" ? "Combo chưa giao" : "Chênh lệch sau đổi vé")}
              </p>
              <p>
                Thực thu {money(x.received)} · Đã hoàn {money(x.returned)} · Ưu đãi {money(x.discount_amount)}{" "}
                · Đã dùng {x.points_spent} điểm · {x.delivered_at ? "Đã giao hàng" : "Chưa giao hàng"}
              </p>
              <p>
                {x.kind === "combo"
                  ? "Hoàn phần combo chưa giao"
                  : x.kind === "full"
                    ? "Hoàn nguyên đơn thay " + x.seats + " vé bồi thường"
                    : "Chỉ hoàn chênh lệch, vé mới vẫn còn hiệu lực"}{" "}
                {x.document && " · Chứng từ " + x.document}
              </p>
              {can(user, "approve") && x.state === "requested" && x.author !== user.id && (
                <Form
                  title={"Xét hoàn " + money(x.amount)}
                  save={save("review", (v) => ({ ...v, target: x.id, approve: v.decision === "yes" }))}
                >
                  <Field
                    name="decision"
                    label="Quyết định"
                    options={{ yes: "Duyệt", ...(x.kind === "full" ? { no: "Từ chối" } : {}) }}
                  />
                  {reason}
                </Form>
              )}
              {can(user, "finance") && ["due", "failed", "reconcile"].includes(x.state) && (
                <Form
                  title={"Xác nhận kết quả chi " + money(x.amount)}
                  save={save("pay", (v) => ({ ...v, target: x.id, amount: x.amount }))}
                >
                  <Field
                    name="method"
                    label="Phương thức"
                    options={{ bank: "Chuyển khoản", cash: "Tiền mặt" }}
                  />
                  <Field
                    name="state"
                    label="Kết quả"
                    options={{ reconcile: "Cần đối soát", failed: "Thất bại", paid: "Đã kiểm chứng và chi" }}
                  />
                  <Field name="document" label="Mã chứng từ" optional />
                  {reason}
                </Form>
              )}
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
function Tariff({ data, save }) {
  const [roomId, room] = useState(data.rooms[0]?.id),
    [grade, choose] = useState("vip"),
    [cfg, set] = useState(data.tariff || { rooms: {}, rules: [], holidays: [] }),
    [showId, select] = useState("");
  const r = data.rooms.find((x) => x.id === roomId),
    map = cfg.rooms[roomId] || {},
    show = data.showtimes.find((x) => x.id === showId && x.roomId === roomId);
  const grades = { standard: "Thường", vip: "VIP", pair: "Đôi" };
  function assign(seat) {
    const n = +seat.slice(1),
      other = seat[0] + (n % 2 ? n + 1 : n - 1);
    const next = { ...map, [seat]: grade };
    if (grade === "pair" || map[seat] === "pair") next[other] = grade;
    set({ ...cfg, rooms: { ...cfg.rooms, [roomId]: next } });
  }
  return (
    <details>
      <summary>Hạng ghế & bảng giá</summary>
      <label>
        Phòng
        <select value={roomId} onChange={(e) => room(e.target.value)}>
          {data.rooms.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Hạng gán
        <select value={grade} onChange={(e) => choose(e.target.value)}>
          {Object.entries(grades).map(([k, x]) => (
            <option key={k} value={k}>
              {x}
            </option>
          ))}
        </select>
      </label>
      <label>
        Suất xem thử
        <select onChange={(e) => select(e.target.value)}>
          <option value="">Chọn giờ</option>
          {data.showtimes
            .filter((x) => x.roomId === roomId)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {when(x.startTime)}
              </option>
            ))}
        </select>
      </label>
      <p>Ghế đôi tính theo từng chỗ, mua cả cặp. Ưu tiên cao nhất thắng. Giờ kết thúc không bao gồm.</p>
      {r &&
        Array.from({ length: r.rows }, (_, i) => (
          <div key={i}>
            {Array.from({ length: r.cols }, (_, j) => {
              const seat = String.fromCharCode(65 + i) + (j + 1);
              return (
                <button key={seat} onClick={() => assign(seat)}>
                  {seat} {grades[map[seat] || "standard"]} {show && money(quote(cfg, show, [seat])[0].amount)}
                </button>
              );
            })}
          </div>
        ))}
      <Form
        title="Thêm quy tắc vào bản nháp"
        submit="Thêm"
        save={(v) =>
          set({
            ...cfg,
            rules: [...cfg.rules, { ...v, id: crypto.randomUUID(), priority: +v.priority, price: +v.price }],
          })
        }
      >
        <Field name="grade" label="Hạng" options={grades} />
        <Field
          name="day"
          label="Ngày"
          options={{ all: "Tất cả", weekday: "Ngày thường", weekend: "Cuối tuần", holiday: "Ngày lễ" }}
        />
        <Field name="from" type="date" label="Từ" />
        <Field name="to" type="date" label="Đến" />
        <Field name="start" type="time" value="00:00" label="Bắt đầu" />
        <Field name="end" value="24:00" label="Kết thúc HH:mm" />
        <Field name="priority" type="number" label="Ưu tiên" />
        <Field name="price" type="number" label="Giá mỗi chỗ" />
      </Form>
      {cfg.rules.map((x) => (
        <p key={x.id}>
          {grades[x.grade]} · {x.day} · {x.from} – {x.to} · {x.start} – {x.end} · {x.priority} ·{" "}
          {money(x.price)}{" "}
          <button onClick={() => set({ ...cfg, rules: cfg.rules.filter((y) => y.id !== x.id) })}>Bỏ</button>
        </p>
      ))}
      <Form
        title="Lưu sơ đồ và bảng giá"
        save={async (v, key) => {
          const holidays = v.holidays
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
          await save("tariff", () => ({ config: { ...cfg, holidays } }))(v, key);
          set({ ...cfg, holidays, id: key });
        }}
      >
        <Field
          name="holidays"
          optional
          label="Ngày lễ YYYY-MM-DD cách nhau bằng dấu phẩy"
          value={cfg.holidays.join(",")}
        />
      </Form>
    </details>
  );
}
function Schedule({ data, save, batches }) {
  const [rows, set] = useState([]);
  async function build(v, f) {
    const list = [],
      blocked = (await operation()).blocks.filter((x) => x.seat === "*").map((x) => x.room_id);
    for (
      let day = Date.parse(v.from);
      day <= Date.parse(v.to) && day < Date.parse(v.from) + 86400000 * 62;
      day += 86400000
    ) {
      const date = new Date(day).toISOString().slice(0, 10);
      if (v.exclude.includes(date)) continue;
      if (v.copy) {
        for (const s of data.showtimes.filter(
          (s) =>
            new Date(Date.parse(s.startTime) + 25200000 + 604800000).toISOString().startsWith(date) &&
            s.roomId === v.roomId,
        ))
          list.push({ ...s, startTime: new Date(Date.parse(s.startTime) + 604800000).toISOString() });
      } else if (f.getAll("day").includes(String(new Date(day).getUTCDay())))
        for (const time of v.times.split(","))
          list.push({
            roomId: v.roomId,
            movieId: v.movieId,
            price: +v.price,
            format: v.format,
            startTime: new Date(date + "T" + time.trim() + "+07:00").toISOString(),
          });
    }
    set(preview(list, data.showtimes, data.movies, blocked).map((r) => ({ ...r, selected: !r.error })));
  }
  return (
    <details>
      <summary>Tạo lịch chiếu hàng loạt</summary>
      <Form title="Xem trước tối đa 62 ngày" submit="Xem lịch" save={build}>
        <Field name="movieId" label="Phim" options={options(data.movies)} />
        <Field name="roomId" label="Phòng" options={options(data.rooms)} />
        <Field name="from" type="date" label="Từ" />
        <Field name="to" type="date" label="Đến" />
        <Field name="times" label="Giờ cách nhau bằng dấu phẩy" value="19:00" />
        <Field name="format" label="Định dạng" value="2D" />
        <Field name="price" label="Giá" type="number" value={90000} />
        <Field name="exclude" optional label="Loại trừ YYYY-MM-DD" />
        {["CN", "T2", "T3", "T4", "T5", "T6", "T7"].map((x, i) => (
          <label key={i}>
            <input type="checkbox" name="day" value={i} defaultChecked />
            {x}
          </label>
        ))}
        <label>
          <input type="checkbox" name="copy" />
          Sao chép phòng từ tuần trước
        </label>
      </Form>
      {rows.length > 0 && (
        <Form
          title={"Lưu " + rows.filter((x) => x.selected).length + " suất đã chọn"}
          save={async (v, k) => {
            await save("schedule", () => ({ rows: rows.filter((x) => x.selected) }))(v, k);
            set([]);
          }}
        >
          {rows.map((r, i) => (
            <label key={i}>
              <input
                type="checkbox"
                disabled={!!r.error}
                checked={r.selected}
                onChange={() => set(rows.map((x) => (x === r ? { ...x, selected: !r.selected } : x)))}
              />
              {when(r.startTime)} · {options(data.movies)[r.movieId]} · {money(r.price)} ·{" "}
              {r.error || "Hợp lệ"}
            </label>
          ))}
        </Form>
      )}
      {batches.map((x) => (
        <Form
          key={x.id}
          title={"Hủy suất chưa bán trong đợt " + x.id + " (" + x.n + ")"}
          save={save("undo", () => ({ target: x.id }))}
        />
      ))}
    </details>
  );
}

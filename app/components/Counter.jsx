"use client";
import { useState } from "react";
import { can, duties } from "@/lib/duties";
import { Form, when, money } from "./Work";
export default function Counter({ info: i, user: u, data, save }) {
  const [combo, setCombo] = useState(""),
    [qty, setQty] = useState(1);
  const item = data.combos.find((c) => c.id === combo);
  const total = qty * (item?.price || 0);
  const alerts = i.lots.filter((x) => x.days <= 7);
  return (
    <>
      <div className="counter-alerts" role="status">
        {i.stock.some((x) => x.available <= x.minimum) && (
          <strong>
            {i.stock.filter((x) => x.available <= x.minimum).length} nguyên liệu chạm mức cần nhập
          </strong>
        )}
        {alerts.length > 0 && <strong>{alerts.length} lô hết hạn hoặc còn tối đa 7 ngày</strong>}
        {i.refunds.some((x) => ["requested", "due", "reconcile", "failed"].includes(x.state)) && (
          <strong>
            {i.refunds.filter((x) => ["requested", "due", "reconcile", "failed"].includes(x.state)).length} hồ
            sơ hoàn cần xử lý
          </strong>
        )}
        {i.discrepancies.length > 0 && <strong>{i.discrepancies.length} ca lệch quỹ chưa xác nhận</strong>}
      </div>
      {can(u, "sales") && (
        <details>
          <summary>Bán bắp nước riêng · {i.selling ? "Đang mở quỹ" : "Chưa mở quỹ"}</summary>
          {!i.selling ? (
            <p>
              Vào Lịch làm việc & bàn giao, chọn Đầu ca và ca bán vé hiện tại để mở quỹ trước khi thu tiền.
            </p>
          ) : (
            <Form
              title={"Giao tại quầy · thu " + money(total)}
              submit="Đã thu tiền mặt và giao hàng"
              save={save("retail", (v) => ({ ...v, qty: +v.qty, total }))}
            >
              <label>
                Combo
                <select required name="target" value={combo} onChange={(e) => setCombo(e.target.value)}>
                  <option value="">Chọn combo</option>
                  {data.combos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {money(c.price)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Số lượng
                <input
                  type="number"
                  name="qty"
                  min="1"
                  max="20"
                  required
                  value={qty}
                  onChange={(e) => setQty(+e.target.value)}
                />
              </label>
            </Form>
          )}
          {i.foodOrders.map((x) => (
            <p key={x.id}>
              {when(x.stamp)} · {x.name} × {x.qty} · {money(x.total)} · {x.id.slice(0, 8)}
            </p>
          ))}
        </details>
      )}
      <details>
        <summary>Chấm công & biên bản bàn giao</summary>
        <p>Ca bán vé tự chấm công khi mở và chốt quỹ. Ca khác chấm công tại đây.</p>
        {i.roster
          .filter((x) => x.worker === u.id && x.duty !== "sales" && !i.hours.some((h) => h.plan === x.id))
          .map((x) => (
            <Form
              key={x.id}
              title={"Nhận ca " + duties[x.duty]}
              save={save("clockIn", () => ({ target: x.id }))}
            />
          ))}
        {i.hours.map((h) => (
          <div key={h.plan}>
            <p>
              {h.name} · {duties[h.duty]} · {when(h.arrival)} → {h.departure ? when(h.departure) : "Đang làm"}
              {Date.parse(h.arrival) - Date.parse(h.start) > 60000 && " · Đến muộn"}
              {h.departure && h.departure < h.finish && " · Về sớm"}
            </p>
            {h.worker === u.id && !h.departure && h.duty !== "sales" && (
              <Form title="Kết thúc ca" save={save("clockOut", () => ({ target: h.plan }))} />
            )}
          </div>
        ))}
        {i.lastClose.map(
          (c) =>
            !i.handovers.some((h) => h.closure === c.id) && (
              <Form
                key={c.id}
                title={"Bàn giao quỹ đã chốt " + money(c.counted) + " · " + when(c.closed_at)}
                save={save("handover", (v) => ({ ...v, target: c.id }))}
              >
                <label>
                  Email người nhận
                  <input name="email" type="email" required />
                </label>
                <label>
                  Ghi chú
                  <input name="reason" maxLength={100} required />
                </label>
              </Form>
            ),
        )}
        {i.handovers.map((h) => (
          <div key={h.closure}>
            <p>
              {when(h.closed_at)} · {h.name} · {money(h.counted)} · {h.note} ·{" "}
              {h.accepted ? when(h.accepted) : "Chờ nhận"}
            </p>
            {h.recipient === u.id && !h.accepted && (
              <Form title="Xác nhận đã nhận bàn giao" save={save("accept", () => ({ target: h.closure }))} />
            )}
          </div>
        ))}
      </details>
      {can(u, "stock") && (
        <details>
          <summary>Nhà cung cấp & lô nguyên liệu · {alerts.length} lô cần kiểm tra</summary>
          <p>
            Xuất lô còn hạn theo hạn dùng gần nhất trước, sau đó dùng hàng không theo lô. Giá vốn tính theo
            giá chuẩn lúc giữ hàng.
          </p>
          <Form title="Thêm nhà cung cấp" save={save("supplier")}>
            <label>
              Tên
              <input name="name" required />
            </label>
            <label>
              Liên hệ
              <input name="contact" required />
            </label>
          </Form>
          {i.suppliers.map((x) => (
            <p key={x.id}>
              {x.name} · {x.contact}
            </p>
          ))}
          <Form
            title="Nhập lô và cập nhật đơn giá chuẩn"
            save={save("lot", (v) => ({ ...v, qty: +v.qty, cost: +v.cost }))}
          >
            <label>
              Nhà cung cấp
              <select name="supplier" required>
                {i.suppliers.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nguyên liệu
              <select name="target" required>
                {i.stock.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.id} · {x.unit}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Mã lô
              <input name="label" required />
            </label>
            <label>
              Dùng đến
              <input name="expiry" type="date" required />
            </label>
            <label>
              Số lượng
              <input name="qty" type="number" min={1} required />
            </label>
            <label>
              Đơn giá
              <input name="cost" type="number" min={0} required />
            </label>
          </Form>
          {i.lots.map((x) => (
            <div key={x.id}>
              <p>
                {x.days < 0 ? "Hết hạn · " : x.days <= 7 ? "Sắp hết hạn · " : ""}
                {x.expiry} · {x.item} · {x.name} · {x.label} · Còn {x.remaining}/{x.qty} · {money(x.cost)}
              </p>
              {x.days < 0 && (
                <Form
                  title="Ghi nhận hủy lô hết hạn"
                  save={save("dispose", () => ({
                    qty: x.remaining,
                    target: x.id,
                    reason: "Hết hạn " + x.label,
                  }))}
                />
              )}
            </div>
          ))}
        </details>
      )}
      {can(u, "finance") && (
        <details>
          <summary>Khóa sổ cuối ngày</summary>
          <p>
            Chỉ khóa ngày đã qua theo giờ Việt Nam. Chốt quỹ, duyệt chi, xử lý lệch quỹ và đối soát chuyển
            khoản trước. Bản chốt lưu nguyên số liệu tại thời điểm khóa.
          </p>
          {u.role === "admin" && (
            <Form title="Khóa ngày và ngừng nhận phiếu chi ghi lùi ngày" save={save("closeDay")}>
              <label>
                Ngày
                <input type="date" name="target" required />
              </label>
              <label>
                Biên bản
                <input name="reason" maxLength={100} required />
              </label>
            </Form>
          )}
          {i.days.map((x) => {
            const d = JSON.parse(x.summary);
            return (
              <p key={x.day}>
                {x.day} · {x.note} · Thu {money(d.received)} · Hoàn {money(d.returned)} · Giá vốn{" "}
                {money(d.cost)} · Chi phí {money(d.expenses)} · Ước tính{" "}
                {money(d.received - d.returned - d.cost - d.expenses)} · Chờ hoàn {money(d.pending)} ·{" "}
                {d.gaps} đơn thiếu giá vốn
              </p>
            );
          })}
        </details>
      )}
      {can(u, "shift") && (
        <details>
          <summary>Hiệu suất trong 30 ngày</summary>
          {i.performance.map((x, n) => (
            <p key={n}>
              {x.name} · {x.orders} đơn vé · {x.entries} lượt soát · Bán lẻ {money(x.retail)}
            </p>
          ))}
        </details>
      )}
    </>
  );
}

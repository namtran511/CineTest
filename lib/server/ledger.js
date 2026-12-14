// Both the XLSX evidence and the dashboard use this set of entries in the same D1 batch.
// A reversal is a negative expense. A replacement ticket is not a cash refund.
export const ledger = `WITH period(lo,hi) AS (VALUES(?,?)),
  legacy AS (
    SELECT b.id,b.total,b.created_at,b.refund_status,
      (SELECT min(a.created_at) FROM audit_logs a WHERE entity='bookings' AND entity_id=b.id
        AND json_extract(a.before_json,'$.refundStatus')='pending'
        AND json_extract(a.after_json,'$.refundStatus')='refunded') AS recorded
    FROM bookings b WHERE b.refund_status IN ('pending','refunded')
    AND NOT EXISTS(SELECT 1 FROM refunds WHERE booking=b.id AND kind='full')
  ),
  cash(kind,ref,stamp,amount,detail) AS MATERIALIZED (
    SELECT 'Thu vé',b.id,paid_at,coalesce((SELECT old_total FROM swaps WHERE booking=b.id AND state='done'
        ORDER BY completed LIMIT 1),total)+b.released_amount,payment_method
      FROM bookings b,period WHERE paid_at>=lo AND paid_at<hi
    UNION ALL SELECT 'Bán lẻ',id,stamp,total,name FROM counter_orders,period WHERE stamp>=lo AND stamp<hi
    UNION ALL SELECT 'Thu đổi vé',id,completed,delta,booking FROM swaps,period
      WHERE completed>=lo AND completed<hi AND delta>0 AND state='done'
    UNION ALL SELECT 'Hoàn',id,paid,amount,document FROM refunds,period
      WHERE paid>=lo AND paid<hi AND state='paid'
    UNION ALL SELECT 'Hoàn cũ theo xác nhận',id,recorded,total,'SePay' FROM legacy,period
      WHERE recorded>=lo AND recorded<hi AND refund_status='refunded'
  ),
  ledger AS (
    SELECT * FROM cash
    UNION ALL SELECT 'Giá vốn',source,stamp,qty*cost,item FROM allocations,period
      WHERE stamp>=lo AND stamp<hi AND state='issued'
    UNION ALL SELECT 'Chi phí',id,stamp,amount,document FROM expenses,period
      WHERE approved IS NOT NULL AND stamp>=lo AND hi>lo
        AND date(stamp,'+7 hours')<=date(hi,'+7 hours','-0.001 seconds')
  )`;
export const ledgerSummary = ledger + `
  SELECT coalesce(sum(amount) FILTER(WHERE kind IN ('Thu vé','Thu đổi vé','Bán lẻ')),0) collected,
    coalesce(sum(amount) FILTER(WHERE kind IN ('Hoàn','Hoàn cũ theo xác nhận')),0) returned,
    coalesce(sum(amount) FILTER(WHERE kind='Giá vốn'),0) cost,
    coalesce(sum(amount) FILTER(WHERE kind='Chi phí'),0) expenses,
    (SELECT coalesce(sum(amount),0) FROM refunds,period WHERE created>=lo AND created<hi AND state NOT IN('paid','rejected','withdrawn','expired')) pending,
    coalesce(sum(amount) FILTER(WHERE kind='Bán lẻ'),0) counter,
    (SELECT coalesce(sum(json_extract(j.value,'$.amount')-json_extract(j.value,'$.discount')),0) FROM bookings b,period,json_each(b.lines) j WHERE b.paid_at>=lo AND b.paid_at<hi AND json_extract(j.value,'$.combo') IS NOT NULL) food,
    (SELECT coalesce(sum(face_value),0) FROM membership_rewards WHERE status='available' AND julianday(valid_until)>julianday('now')) credits,
    (SELECT count(*) FROM admissions,period WHERE entered>=lo AND entered<hi) entries,
    (SELECT count(*) FROM bookings,period WHERE delivered_at>=lo AND delivered_at<hi AND coalesce(unmapped_stock,1)=1)
    +(SELECT count(*) FROM counter_orders o,period WHERE stamp>=lo AND stamp<hi AND NOT EXISTS(SELECT 1 FROM allocations WHERE source='counter:'||o.id))
    +(SELECT count(*) FROM membership_rewards r,period WHERE type='combo' AND fulfilled_at>=lo AND fulfilled_at<hi
      AND NOT EXISTS(SELECT 1 FROM allocations WHERE source='gift:'||r.id)) gaps,
    (SELECT coalesce(sum(e.amount),0) FROM payment_events e,period WHERE e.received_at>=lo AND e.received_at<hi
      AND e.transfer_type='in' AND e.outcome NOT IN ('paid','exchange_paid','wrong_account','wrong_bank')
      AND NOT EXISTS(SELECT 1 FROM payment_resolutions r WHERE r.transaction_id=e.transaction_id)) unmatched,
    (SELECT coalesce(sum(total),0) FROM legacy,period WHERE created_at>=lo AND created_at<hi AND refund_status='pending') legacyDue,
    (SELECT coalesce(sum(total),0) FROM legacy,period WHERE created_at>=lo AND created_at<hi
        AND refund_status='refunded' AND recorded IS NULL) undated,
    (SELECT count(*) FROM bookings,period WHERE created_at>=lo AND created_at<hi AND total>0
        AND paid_at IS NULL AND status IN ('paid','checked_in')) missing,
    (SELECT count(*) FROM expenses,period WHERE approved IS NULL AND stamp>=lo AND hi>lo
        AND date(stamp,'+7 hours')<=date(hi,'+7 hours','-0.001 seconds')) unapproved
    FROM ledger`;

export const cashNotes = "Số tiền tính bằng VND. Thu khi nhận tiền đơn hoặc hoàn tất đổi vé. Bồi thường bằng vé giữ nguyên tiền thu. Trừ hoàn theo ngày chi, hoàn cũ theo ngày xác nhận có nhật ký. Giá vốn theo ngày chuẩn bị hoặc giao trực tiếp, chi phí đã duyệt theo ngày phiếu. Lợi nhuận = thu thuần − giá vốn − chi phí. Các khoản chờ xử lý bên dưới chưa điều chỉnh lợi nhuận.";

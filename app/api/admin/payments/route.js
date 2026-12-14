import { requireUser } from "@/lib/server/auth";
import { getDb, getEnv } from "@/lib/server/db";
import { api, HttpError, jsonBody, stringField } from "@/lib/server/http";
import { expirePendingPayments, publicPaymentConfiguration } from "@/lib/server/sepay";

export const GET = api(async request => {
    await requireUser(request, ["admin"]);
    const db = await getDb();
    await expirePendingPayments(db);
    const params=new URL(request.url).searchParams;
    const query=(params.get('q')||'').trim().slice(0,80);
    const day=params.get('day')||'';
    const events=await db.prepare(`SELECT e.transaction_id,e.code,e.amount,e.account_number,e.transfer_type,e.outcome,e.received_at,r.note,r.resolved_at,u.name AS operator
      FROM payment_events e LEFT JOIN payment_resolutions r ON r.transaction_id=e.transaction_id LEFT JOIN users u ON r.actor=u.id
      WHERE (instr(upper(e.code),upper(?)) OR instr(e.transaction_id,?)) AND (?='' OR date(e.received_at,'+7 hours')=?)
      ORDER BY e.received_at DESC,e.transaction_id DESC LIMIT 100 OFFSET ?`).bind(query,query,day,day,Math.max(0,parseInt(params.get('offset'))||0)).all();
    const refunds = await db.prepare("SELECT id,code,total,refund_status FROM bookings WHERE payment_provider='sepay' AND refund_status='pending' ORDER BY created_at DESC LIMIT 100").all();
    return Response.json({ configuration: publicPaymentConfiguration(getEnv()), events: events.results, refunds: refunds.results });
});

export const POST = api(async request => {
    await requireUser(request, ["admin"]);
    const body = await jsonBody(request);
    if(body.action==='resolve'){
        const actor=await requireUser(request,['admin']);
        const result=await (await getDb()).prepare(`INSERT OR IGNORE INTO payment_resolutions(transaction_id,actor,note,resolved_at)
          SELECT transaction_id,?,?,? FROM payment_events WHERE transaction_id=? AND outcome NOT IN ('paid','outgoing','exchange_paid','exchange_received')`)
          .bind(actor.id,stringField(body.reason,'Kết quả và chứng từ',10,500),new Date().toISOString(),stringField(body.id,'Giao dịch',1,100)).run();
        if(!result.meta.changes) throw new HttpError(409,'Giao dịch không còn cần xử lý.');
        return Response.json({success:true});
    }
    if (body.action !== "record_refund") throw new HttpError(400, "Thao tác không hợp lệ.");
    stringField(body.reason, "Thông tin hoàn tiền (ngân hàng, mã giao dịch)", 10, 500);
    const id = stringField(body.bookingId, "Mã đơn", 1, 100);
    const result = await (await getDb()).prepare("UPDATE bookings SET refund_status='refunded' WHERE id=? AND status='cancelled' AND payment_provider='sepay' AND refund_status='pending'").bind(id).run();
    if (!result.meta.changes) throw new HttpError(409, "Đơn không còn chờ hoàn tiền.");
    return Response.json({ success: true });
});

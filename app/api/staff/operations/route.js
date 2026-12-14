import { demand } from "@/lib/server/auth";
import {requireUser} from "@/lib/server/auth";
import {getDb} from "@/lib/server/db";
import {api,HttpError,jsonBody,stringField} from "@/lib/server/http";

const openCash = "seller_id=? AND payment_method='cash' AND paid_at IS NOT NULL AND shift_id IS NULL AND total>0";
const authorized = request => requireUser(request, ["staff","admin"]);

export const GET = api(async request => {
    const user = await authorized(request);
    const db = await getDb();
    const admin = user.role === "admin";
    demand(user,"sales","shift","finance");
    const [cash, shifts, blocks, claims, interrupted] = await db.batch([
        db.prepare(`SELECT orders,expected,moves FROM drawer WHERE id=?`).bind(user.id),
        db.prepare(`SELECT c.*,u.name FROM cash_closures c JOIN users u ON u.id=c.seller_id
          WHERE (?=1 OR c.seller_id=?) ORDER BY closed_at DESC LIMIT 30`).bind(+admin,user.id),
        db.prepare("SELECT * FROM room_blocks ORDER BY created_at DESC"),
        db.prepare("SELECT bookings.id,code,seats,total,movie_id FROM bookings JOIN showtimes ON showtimes.id=bookings.showtime_id WHERE compensation='counter' ORDER BY created_at LIMIT 100"),
        db.prepare(`SELECT s.id,m.title,r.name,s.start_time,COUNT(*) remaining FROM showtimes s
          JOIN movies m ON s.movie_id=m.id JOIN rooms r ON s.room_id=r.id JOIN bookings b ON b.showtime_id=s.id
          JOIN metadata d ON d.key='cancelled-showtime:'||s.id
          WHERE ?=1 AND b.status IN ('paid','pending','checked_in') GROUP BY s.id`).bind(+admin)
    ]);
    return Response.json({selling:!!await db.prepare("SELECT 1 FROM selling WHERE worker=?").bind(user.id).first(),cash:cash.results[0],shifts:shifts.results,blocks:blocks.results,claims:claims.results,interrupted:interrupted.results});
});

export const POST = api(async request => {
    const user = await authorized(request);
    const db = await getDb();
    const body = await jsonBody(request);
    if(body.action==="close") demand(user,"sales","finance","shift"); else demand(user,["deliver","preparing","ready"].includes(body.action)?"food":"sales");
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    let result;
    if(["preparing","ready"].includes(body.action)){
        result=await db.prepare("UPDATE bookings SET food_state=? WHERE id=? AND delivered_at IS NULL AND json_array_length(combos)>0 AND food_state=?").bind(body.action,stringField(body.id,"Đơn",1,100),body.action==="ready"?"preparing":"waiting").run();
    } else if(body.action==="deliver") {
        result=await db.prepare(`UPDATE bookings SET delivered_at=?,delivered_by=? WHERE id=?
          AND status IN ('paid','checked_in') AND json_array_length(combos)>0 AND delivered_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM metadata WHERE key='cancelled-showtime:'||showtime_id)`)
          .bind(now,user.id,stringField(body.id,"Đơn",1,100)).run();
    } else if(body.action==="close") {
        if(!Number.isSafeInteger(body.counted)||body.counted<0||!Number.isSafeInteger(body.expected)||!Number.isSafeInteger(body.orders))
            throw new HttpError(400,"Kiểm tra số tiền thực đếm.");
        const note=stringField(body.reason??"","Ghi chú",body.expected===body.counted?0:5,300);
        // Recheck the exact open total inside the same transaction that marks its orders.
        [result]=await db.batch([
            db.prepare(`INSERT INTO cash_closures(id,seller_id,expected,counted,orders,note,closed_at)
              SELECT ?,?,expected,?,orders,?,? FROM drawer WHERE id=? AND orders+moves>0 AND expected=? AND orders=?`)
              .bind(id,user.id,body.counted,note,now,user.id,body.expected,body.orders),
            db.prepare(`UPDATE bookings SET shift_id=? WHERE ${openCash} AND EXISTS(SELECT 1 FROM cash_closures WHERE id=?)`).bind(id,user.id,id)
        ]);
    } else if(body.action==="receipt") {
        const note=stringField(body.reason,"Biên nhận",5,300);
        result=await db.prepare("UPDATE bookings SET compensation='handed_over',receipt_ref=? WHERE id=? AND compensation='counter' AND status='cancelled'")
            .bind(JSON.stringify({actor:user.id,now,note}),stringField(body.id,"Đơn",1,100)).run();
    } else {
        if(user.role!=="admin") throw new HttpError(403,"Chỉ quản trị viên được điều chỉnh phòng.");
        if(body.action==="unblock") {
            result=await db.prepare("DELETE FROM room_blocks WHERE id=?").bind(stringField(body.id,"Mã khóa",1,100)).run();
        } else if(body.action==="block") {
            const seat=stringField(body.seat,"Ghế",1,3).toUpperCase();
            const room=await db.prepare("SELECT * FROM rooms WHERE id=?").bind(stringField(body.roomId,"Phòng",1,100)).first();
            if(!room || (seat!=="*" && (!/^[A-Z][1-9]\d?$/.test(seat)||seat.charCodeAt(0)-65>=room.rows||Number(seat.slice(1))>room.cols)))
                throw new HttpError(400,"Mã ghế không thuộc phòng.");
            result=await db.prepare("INSERT OR IGNORE INTO room_blocks(id,room_id,seat,reason,actor,created_at) VALUES(?,?,?,?,?,?)")
               .bind(id,room.id,seat,stringField(body.reason,"Lý do",3,300),user.id,now).run();
        } else throw new HttpError(400,"Thao tác không hợp lệ.");
    }
    if(!result.meta.changes) throw new HttpError(409,"Dữ liệu đã thay đổi hoặc thao tác đã hoàn tất. Hãy tải lại.");
    return Response.json({ok:true});
});

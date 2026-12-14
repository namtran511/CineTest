import {quote,allocate,sumLines,applyCredits,promoPrice,pair} from "../pricing.js";
import {can} from "../duties.js";
import {demand} from "./auth";
import { discounted, cancellationMinutes as cancelLimit, canCheckIn, saleCutoffMs } from "../booking-rules.js";
import { getDb, getEnv } from "./db";
import { HttpError, stringField } from "./http";
import { mapShowtime } from "./catalog";
import { birthdayWindow, MEMBERSHIP_RULES } from "../membership-rules";
import { seatHoldToken } from "./seat-holds";
import { expirePendingPayments, paymentConfiguration, paymentInstructions } from "./sepay";
const bookingSelect = "SELECT b.*,m.age_rating,m.duration,(SELECT json_group_array(json_object('id',a.id,'seat',a.seat,'entered',a.entered,'agent',a.agent)) FROM admissions a WHERE a.booking=b.id) admissions,m.title AS movie_title,r.name AS room_name,s.start_time,CASE WHEN b.seller_id=b.user_id THEN 'Khách vãng lai' ELSE u.name END AS customer_name FROM bookings b JOIN showtimes s ON s.id=b.showtime_id JOIN movies m ON m.id=s.movie_id JOIN rooms r ON r.id=s.room_id JOIN users u ON u.id=b.user_id";
function mapBooking(row) {
    return { finished:row.finished,foodState:row.food_state, releasedAmount:row.released_amount, duration:row.duration, transaction:row.payment_transaction_id,admissions:JSON.parse(row.admissions),age:row.age_rating,lines:JSON.parse(row.lines),compensation:row.compensation, deliveredAt:row.delivered_at, walkIn:row.seller_id===row.user_id, id: String(row.id), userId: String(row.user_id), showtimeId: String(row.showtime_id), seats: JSON.parse(String(row.seats)), combos: JSON.parse(String(row.combos)), total: Number(row.total), code: String(row.code), status: row.status, createdAt: String(row.created_at), movieTitle: String(row.movie_title), roomName: String(row.room_name), startTime: String(row.start_time), customerName: String(row.customer_name), pointsSpent: Number(row.points_spent || 0), pointsEarned: Number(row.points_earned || 0), discountAmount: Number(row.discount_amount || 0), birthdayYear: row.birthday_year, rewardId: row.reward_id, paymentMethod: row.payment_method, paymentProvider: row.payment_provider, expiresAt: row.expires_at, paidAt: row.paid_at, refundStatus: row.refund_status, payment: paymentInstructions(row), serverNow: Date.now() };
}
export async function getBooking(id, refresh=true) { const db = await getDb(); if(refresh) await expirePendingPayments(db); const row = await db.prepare(`${bookingSelect} WHERE b.id=?`).bind(id).first(); return row ? mapBooking(row) : null; }
export function scoped(user,booking){
    if(user.role!=="staff"||can(user,"sales"))return booking;
    demand(user,"gate","food");
    const {id,code,seats,age,startTime,roomName,movieTitle,status,showtimeId,deliveredAt,admissions,combos}=booking;
    return {foodState:booking.foodState,finished:booking.finished,id,code,seats,age,startTime,roomName,movieTitle,status,showtimeId,deliveredAt,
        admissions:admissions.map(x=>can(user,"gate")?x:{seat:x.seat,entered:x.entered}),
        combos:can(user,"food")?combos.map(({id,name,qty})=>({id,name,qty})):[]};
}
export async function listBookings(user, query = "", status="", offset=0) {
    const db = await getDb();
    await expirePendingPayments(db);
    const filters = [];
    const values = [];
    if (user.role === "user") {
        filters.push("b.user_id=?");
        values.push(user.id);
    }
    if(status && status!=="all"){ filters.push("b.status=?"); values.push(status); }
    if(user.role==="staff"&&!can(user,"sales")){
        demand(user,"gate","food");
        const term=query.trim().toUpperCase();
        if(!term)return [];
        filters.push("(b.code=? OR EXISTS(SELECT 1 FROM admissions WHERE booking=b.id AND id=?))");
        values.push(term,term);
    }else if (query) {
        let term = query.slice(0, 48);
        while (new TextEncoder().encode(term).length > 48)
            term = term.slice(0, -1);
        filters.push("(EXISTS(SELECT 1 FROM admissions a WHERE a.booking=b.id AND a.id=upper(?)) OR b.code LIKE ? OR u.name LIKE ? OR u.email LIKE ? OR m.title LIKE ? OR b.seats LIKE ?)");
        values.push(term);for (let i = 0; i < 5; i++)
            values.push(`%${term}%`);
    }
    const result = await db.prepare(`${bookingSelect}${filters.length ? ` WHERE ${filters.join(" AND ")}` : ""} ORDER BY b.created_at DESC,b.id DESC LIMIT 200 OFFSET ?`).bind(...values,Math.min(10000000,Math.max(0,parseInt(offset,10)||0))).all();
    return result.results.map(row=>scoped(user,mapBooking(row)));
}
export async function createBooking(user, body) {
    if(user.role==="staff")demand(user,"sales");
    const showtimeId = stringField(body.showtimeId, "Suất chiếu", 1, 100);
    const holdToken = seatHoldToken(body.holdToken);
    if (!Array.isArray(body.seats) || body.seats.length < 1 || body.seats.length > 8 || !body.seats.every(s => typeof s === "string"))
        throw new HttpError(400, "Mỗi đơn cần từ 1 đến 8 ghế.");
    const seats = body.seats;
    if (new Set(seats).size !== seats.length)
        throw new HttpError(400, "Danh sách ghế bị trùng.");
    const db = await getDb();
    await expirePendingPayments(db);
    // A retry after a lost response recovers the existing order for this hold.
    const existing = await db.prepare("SELECT id,showtime_id,seats FROM bookings WHERE seat_hold_token=? AND COALESCE(seller_id,user_id)=? AND payment_provider='sepay'").bind(holdToken, user.id).first();
    if (existing) {
        if (existing.showtime_id !== showtimeId || JSON.stringify([...seats].sort()) !== JSON.stringify(JSON.parse(existing.seats).sort())) throw new HttpError(409, "Lượt giữ ghế này đã tạo đơn. Hãy mở Vé của tôi.");
        return getBooking(existing.id,false);
    }
    const activeHolds = await db.prepare("SELECT h.seat FROM seat_holds h JOIN seat_hold_sessions s ON s.id=h.hold_token WHERE s.id=? AND s.user_id=? AND s.showtime_id=? AND s.expires_at>?").bind(holdToken, user.id, showtimeId, Date.now()).all();
    if (seats.some(seat => !activeHolds.results.some(held => held.seat === seat)))
        throw new HttpError(409, "Lượt giữ ghế đã hết hạn hoặc không thuộc về bạn. Vui lòng chọn lại ghế.");
    const showtimeRow = await db.prepare("SELECT * FROM showtimes WHERE id=?").bind(showtimeId).first();
    if (!showtimeRow)
        throw new HttpError(404, "Suất chiếu không tồn tại.");
    const showtime = mapShowtime(showtimeRow);
    if (new Date(showtime.startTime).getTime() <= Date.now() + saleCutoffMs)
        throw new HttpError(400, "Suất chiếu đã bắt đầu hoặc còn dưới 10 phút.");
    const room = await db.prepare("SELECT * FROM rooms WHERE id=?").bind(showtime.roomId).first();
    if (!room)
        throw new HttpError(404, "Phòng chiếu không tồn tại.");
    for (const seat of seats) {
        const match = /^([A-Z])([1-9]\d?)$/.exec(seat);
        if (!match || match[1].charCodeAt(0) - 65 >= room.rows || Number(match[2]) > room.cols)
            throw new HttpError(400, `Ghế ${seat} không hợp lệ.`);
    }
    if (!Array.isArray(body.combos ?? []) || (body.combos ?? []).length > 10)
        throw new HttpError(400, "Combo không hợp lệ.");
    const selectedCombos = [];
    const tariff=JSON.parse((await db.prepare("SELECT value FROM metadata WHERE key='tariff'").first())?.value||"null");
    if(seats.some(seat=>pair(tariff,showtime,seat)&&!seats.includes(pair(tariff,showtime,seat))))throw new HttpError(409,"Cần mua cả cặp.");
    const lines=quote(tariff,showtime,seats);
    let total=sumLines(lines);
    for (const raw of (body.combos ?? [])) {
        if (!raw || typeof raw !== "object")
            throw new HttpError(400, "Combo không hợp lệ.");
        const combo = raw;
        const id = stringField(combo.id, "Combo", 1, 100);
        if (!Number.isInteger(combo.qty) || Number(combo.qty) < 1 || Number(combo.qty) > 5 || selectedCombos.some(c => c.id === id))
            throw new HttpError(400, "Số lượng combo cần từ 1 đến 5 và không được trùng.");
        const row = await db.prepare("SELECT price,name FROM combos WHERE id=?").bind(id).first();
        if (!row)
            throw new HttpError(404, "Combo không tồn tại.");
        total += row.price * Number(combo.qty);
        lines.push({combo:id,name:row.name,qty:combo.qty,unit:row.price,amount:row.price*combo.qty});
        selectedCombos.push({ id, name: row.name, price: row.price, qty: Number(combo.qty) });
    }
    const subtotal = total;
    const points = body.redeemPoints ?? 0;
    if (!Number.isSafeInteger(points) || points < 0 || (body.useBirthday !== undefined && typeof body.useBirthday !== "boolean")) throw new HttpError(400, "Điểm hoặc ưu đãi sinh nhật không hợp lệ.");
    if (body.rewardId && body.rewardIds !== undefined) throw new HttpError(400, "Chỉ chọn một cách gửi danh sách vé thưởng.");
    const rewardIds = body.rewardIds === undefined ? (body.rewardId ? [stringField(body.rewardId, "Vé thưởng", 1, 100)] : []) : body.rewardIds;
    if (!Array.isArray(rewardIds) || rewardIds.length > seats.length || rewardIds.length > 8 || rewardIds.some(value => typeof value !== "string" || value.length < 1 || value.length > 100) || new Set(rewardIds).size !== rewardIds.length)
        throw new HttpError(400, "Số vé thưởng phải khác nhau và không vượt số ghế đã chọn.");
    let applied, promoId=null;
    const rewardId = rewardIds[0] || null;
    if ([Boolean(body.promotionCode), points > 0, Boolean(body.useBirthday), rewardIds.length > 0].filter(Boolean).length > 1) throw new HttpError(400, "Mỗi đơn chỉ áp dụng một loại ưu đãi.");
    let birthdayYear = null, member = null;
    if (points || body.useBirthday || rewardIds.length) {
        if (user.role !== "user") throw new HttpError(403, "Ưu đãi thành viên chỉ dành cho khách hàng.");
        member = await db.prepare("SELECT points,birth_date FROM users WHERE id=? AND role='user' AND deleted_at IS NULL").bind(user.id).first();
        if (!member) throw new HttpError(403, "Tài khoản thành viên không còn hoạt động.");
        if (points > member.points || points * MEMBERSHIP_RULES.pointValueVnd > Math.floor(subtotal * .3)) throw new HttpError(400, "Điểm không đủ hoặc mức giảm vượt 30% đơn hàng.");
        if (points) total -= points * MEMBERSHIP_RULES.pointValueVnd;
        if (body.useBirthday) {
            const window = birthdayWindow(member.birth_date);
            if (!window.active) throw new HttpError(400, "Chưa trong thời gian ưu đãi sinh nhật.");
            if (await db.prepare("SELECT 1 FROM membership_birthday_claims WHERE user_id=? AND birthday_year=?").bind(user.id, window.year).first()) throw new HttpError(409, "Ưu đãi sinh nhật năm này đã được dùng.");
            birthdayYear = window.year;
            total = discounted(subtotal,20);
        }
        if (rewardIds.length) {
            const rewards = await db.prepare(`SELECT id,face_value AS faceValue FROM membership_rewards WHERE id IN (${rewardIds.map(()=>"?").join(",")}) AND user_id=? AND type='ticket' AND status='available' AND (valid_until IS NULL OR julianday(valid_until)>julianday('now'))`).bind(...rewardIds,user.id).all();
            if(rewards.results.length!==rewardIds.length) throw new HttpError(400,"Vé thưởng đã dùng hoặc hết hạn.");
            applied=applyCredits(lines,rewards.results);
            total=applied.reduce((s,l)=>s+l.amount-l.discount,0);
        }
    }
    if (body.promotionCode) {
        const code = stringField(body.promotionCode, "Mã ưu đãi", 1, 30).toUpperCase();
        const promotion = await db.prepare("SELECT * FROM promotions WHERE code=? AND active=1").bind(code).first();
        if (!promotion)
            throw new HttpError(400, "Mã ưu đãi không tồn tại hoặc đã tắt.");
        if (total < promotion.min_total)
            throw new HttpError(400, `Đơn hàng cần đạt ${promotion.min_total.toLocaleString("vi-VN")}đ để áp dụng mã.`);
        promoId=promotion.id; total = promoPrice(total,promotion.discount_percent,promotion.ceiling);
    }
    const config = paymentConfiguration(getEnv());
    const online = config.mode === "sepay" && user.role === "user";
    const allowedMethods = config.mode === "sepay" ? (online ? ["bank"] : ["cash"]) : ["momo", "bank", "card", ...(user.role !== "user" ? ["cash"] : [])];
    if (!allowedMethods.includes(String(body.paymentMethod)))
        throw new HttpError(400, "Phương thức thanh toán không hợp lệ.");
    if (online && total > 0 && !config.configured) throw new HttpError(503, "Thanh toán chuyển khoản đang được thiết lập. Vui lòng thử lại sau.");
    if ((body.expectedTotal !== undefined || getEnv().APP_ENV==='production') && body.expectedTotal !== total)
        throw new HttpError(409, `Giá mới là ${total.toLocaleString('vi-VN')}đ. Hãy kiểm tra và xác nhận lại đơn.`);
    let buyer = user.id;
    const seller = user.role==='user' ? null : user.id;
    if (body.buyerEmail) {
        if (!seller) throw new HttpError(403,'Chỉ quầy được gắn khách hàng.');
        const account=await db.prepare("SELECT id FROM users WHERE email=? AND role='user' AND deleted_at IS NULL").bind(stringField(body.buyerEmail,'Email',3,254).toLowerCase()).first();
        if(!account) throw new HttpError(404,'Không tìm thấy thành viên theo email.');
        buyer=account.id;
    }
    const pending = online && total > 0;
    const hold = pending ? await db.prepare("SELECT expires_at FROM seat_hold_sessions WHERE id=? AND user_id=?").bind(holdToken, user.id).first() : null;
    if (pending && (!hold || hold.expires_at <= Date.now())) throw new HttpError(409, "Lượt giữ ghế đã hết hạn. Vui lòng chọn lại.");
    const provider = pending ? "sepay" : total === 0 ? "complimentary" : config.mode === "demo" ? "demo" : "cash";
    const destination = pending ? JSON.stringify({ bank: config.bank, account: config.account, accountName: config.accountName }) : null;
    const id = crypto.randomUUID();
    const code = `CV${crypto.randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`;
    const now = new Date().toISOString();
    const statements = [db.prepare("INSERT INTO bookings (id,user_id,showtime_id,seats,combos,total,code,status,created_at,payment_method,points_spent,discount_amount,birthday_year,reward_id,seat_hold_token,payment_provider,payment_destination,expires_at,paid_at,seller_id,lines,tariff,promo_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id, buyer, showtimeId, JSON.stringify(seats), JSON.stringify(selectedCombos), total, code, pending ? "pending" : "paid", now, String(body.paymentMethod), points, subtotal-total, birthdayYear, rewardId, holdToken, provider, destination, pending ? hold.expires_at : null, pending ? null : now,seller,JSON.stringify(applied??allocate(lines,subtotal-total,0)),tariff?.id??null,promoId)];
    if (member) {
        // Invalidated eligibility or insufficient funds fails the CHECK constraint,
        // rolling back the booking, seat locks and all benefit claims together.
        statements.push(db.prepare("UPDATE users SET points=CASE WHEN role='user' AND deleted_at IS NULL AND birth_date IS ? THEN points-? ELSE -1 END WHERE id=?").bind(member.birth_date, points, user.id));
    }
    if (points) statements.push(db.prepare("INSERT INTO membership_transactions (id,user_id,delta,description,event_key,booking_id,created_at) VALUES (?,?,?,?,?,?,?)").bind(crypto.randomUUID(), user.id, -points, `Dùng điểm đặt vé ${code}`, `spend:${id}`, id, now));
    if (birthdayYear !== null) statements.push(db.prepare("INSERT INTO membership_birthday_claims (user_id,birthday_year,booking_id) VALUES (?,?,?)").bind(user.id, birthdayYear, id));
    for (const selectedRewardId of rewardIds) {
        statements.push(db.prepare("INSERT INTO membership_reward_claims (reward_id,booking_id) VALUES (?,?)").bind(selectedRewardId, id));
        statements.push(db.prepare("UPDATE membership_rewards SET status='used' WHERE id=? AND user_id=? AND type='ticket' AND status='available'").bind(selectedRewardId, user.id));
    }
    for (const seat of seats)
        statements.push(db.prepare("INSERT INTO booked_seats (id,booking_id,showtime_id,seat) VALUES (?,?,?,?)").bind(crypto.randomUUID(), id, showtimeId, seat));
    statements.push(db.prepare("DELETE FROM seat_hold_sessions WHERE id=? AND user_id=?").bind(holdToken, user.id));
    try {
        await db.batch(statements);
    }
    catch (error) {
        if (/quantity>=reserved/.test(String(error)))throw new HttpError(409,"Combo đã hết hàng. Hãy chọn lại.");
        if (/showtime_cancelled/.test(String(error)))
            throw new HttpError(409, "Suất chiếu đã hủy do sự cố. Vui lòng chọn suất khác.");
        if (/UNIQUE|CHECK constraint|seat_hold_/.test(String(error)))
            throw new HttpError(409, "Ghế, điểm hoặc ưu đãi vừa được sử dụng. Hãy tải lại và kiểm tra đơn hàng.");
        throw error;
    }
    return getBooking(id,false);
}
export async function updateBooking(user, id, action, { incident = false, tickets, code } = {}) {
    const booking = await getBooking(id);
    if (!booking)
        throw new HttpError(404, "Đơn vé không tồn tại.");
    if (user.role === "user" && booking.userId !== user.id)
        throw new HttpError(403, "Bạn không có quyền với đơn vé này.");
    if (action === "cancel" && user.role !== "user" && user.role !== "admin")
        throw new HttpError(403, "Chỉ khách hàng sở hữu vé hoặc quản trị viên được hủy vé.");
    if (booking.status === "pending" && action === "cancel") {
        const result = await (await getDb()).prepare("UPDATE bookings SET status='cancelled' WHERE id=? AND status='pending'").bind(id).run();
        if (!result.meta.changes) throw new HttpError(409, "Trạng thái đơn vừa thay đổi. Hãy tải lại trước khi hủy.");
        return getBooking(id);
    }
    if (booking.status !== "paid" && !(incident && user.role === "admin" && booking.status === "checked_in"))
        throw new HttpError(409, "Chỉ có thể thao tác với vé đã thanh toán và chưa sử dụng.");
    const db = await getDb();
    if (action === "cancel") {
        if(!incident && code && booking.code!==code)throw new HttpError(409,"Mã vé đã thay đổi.");
        if(!incident && (booking.deliveredAt || booking.foodState!=="waiting")) throw new HttpError(409,"Đã giao combo. Vui lòng liên hệ quầy để đối chiếu.");
        const cancellable = incident ? "status IN ('paid','checked_in')" : "status='paid'";
        const cancellationMinutes = cancelLimit(user.role);
        if (!incident && new Date(booking.startTime).getTime() < Date.now() + cancellationMinutes * 60000)
            throw new HttpError(400, `Chỉ có thể hủy trước suất chiếu ít nhất ${cancellationMinutes} phút.`);
        // Restore used rewards separately. Credit only the net payment for each seat.
        const usedRewards = await db.prepare("SELECT COUNT(*) AS total FROM membership_reward_claims WHERE booking_id=?").bind(id).first();
        const returnedSeats = booking.lines
          ? booking.lines.filter(line=>line.seat && line.amount>line.discount).map(line=>({seat:line.seat,value:line.amount-line.discount}))
          : [];
        const manual = !booking.lines && booking.seats.length>Number(usedRewards.total);
        const now = new Date().toISOString();
        const results = await db.batch([
            db.prepare("INSERT INTO actions(id,actor,kind,target,reason,stamp) SELECT ?,?,iif(EXISTS(SELECT 1 FROM bookings WHERE id=? AND code=? AND status IN ('paid','checked_in') AND (? OR food_state='waiting')),?,NULL),?,'',?").bind(crypto.randomUUID(),user.id,id,booking.code,+incident,incident?"incident":"cancel",id,now),
            ...returnedSeats.map(({seat,value}) => db.prepare(`INSERT INTO membership_rewards (id,user_id,reward_key,name,type,points_cost,code,status,created_at,face_value,valid_until) SELECT ?,b.user_id,'movie-ticket','Vé bồi hoàn '||?||' đ','ticket',0,?,'available',?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now','+90 days') FROM bookings b JOIN users u ON u.id=b.user_id WHERE b.seller_id IS NOT b.user_id AND b.id=? AND b.${cancellable} AND u.role='user' AND u.deleted_at IS NULL`).bind(`refund:${id}:${seat}`,value, `CVR${crypto.randomUUID().replaceAll('-', '').toUpperCase()}`, now,value, id)),
            db.prepare(`INSERT INTO membership_transactions (id,user_id,delta,description,event_key,booking_id,created_at) SELECT ?,user_id,points_spent,?,?,id,? FROM bookings WHERE id=? AND ${cancellable} AND points_spent>0`).bind(crypto.randomUUID(), `Hoàn điểm hủy vé ${booking.code}`, `refund:${id}`, new Date().toISOString(), id),
            db.prepare(`UPDATE users SET points=points+(SELECT points_spent FROM bookings WHERE id=?) WHERE id=? AND EXISTS (SELECT 1 FROM bookings WHERE id=? AND ${cancellable})`).bind(id, booking.userId, id),
            db.prepare(`UPDATE membership_rewards SET status='available' WHERE id IN (SELECT reward_id FROM membership_reward_claims WHERE booking_id=?) AND status='used' AND EXISTS (SELECT 1 FROM bookings WHERE id=? AND ${cancellable})`).bind(id, id),
            db.prepare(`DELETE FROM membership_reward_claims WHERE booking_id=? AND EXISTS (SELECT 1 FROM bookings WHERE id=? AND ${cancellable})`).bind(id, id),
            db.prepare(`DELETE FROM membership_birthday_claims WHERE booking_id=? AND EXISTS (SELECT 1 FROM bookings WHERE id=? AND ${cancellable})`).bind(id, id),
            db.prepare(`DELETE FROM booked_seats WHERE booking_id=? AND EXISTS (SELECT 1 FROM bookings WHERE id=? AND ${cancellable})`).bind(id, id),
            db.prepare(`UPDATE bookings SET status='cancelled',refund_status='none',compensation=CASE WHEN ?=0 AND EXISTS(SELECT 1 FROM users u WHERE u.id=bookings.user_id AND bookings.seller_id IS NOT bookings.user_id AND u.role='user' AND u.deleted_at IS NULL) THEN 'tickets' ELSE 'counter' END WHERE id=? AND ${cancellable}`).bind(+manual,id),
        ]);
        if (!results.at(-1).meta.changes)
            throw new HttpError(409, "Trạng thái vé vừa thay đổi.");
    }
    else if (action === "checkin") {
        if (user.role === "user")
            throw new HttpError(403, "Chỉ nhân viên hoặc quản trị viên được soát vé.");
        demand(user,"gate");
        if(!code && !tickets && await db.prepare("SELECT 1 FROM swaps WHERE booking=? AND state='done'").bind(id).first())throw new HttpError(409,"Quét lại mã mới.");
        const delta = new Date(booking.startTime).getTime() - Date.now();
        if (!canCheckIn(delta))
            throw new HttpError(400, "Chỉ soát trong 30 phút trước hoặc sau giờ chiếu và trước khi phim kết thúc.");
        const earned = Math.floor(booking.total / MEMBERSHIP_RULES.earnPerVnd);
        const pending=booking.admissions.filter(a=>!a.entered);
        const chosen=tickets??pending.map(a=>a.id);
        if((code && code!==booking.code)||!Array.isArray(chosen)||!chosen.length||new Set(chosen).size!==chosen.length||chosen.some(id=>!pending.some(a=>a.id===id)))throw new HttpError(409,"Mã ghế đã dùng hoặc không hợp lệ.");
        const results = await db.batch([
            ...chosen.map(key=>db.prepare("UPDATE admissions SET entered=?,agent=? WHERE id=? AND booking=?").bind(new Date().toISOString(),user.id,key,id)),
            db.prepare("INSERT INTO membership_transactions (id,user_id,delta,description,event_key,booking_id,created_at) SELECT ?,b.user_id,?,?,?,b.id,? FROM bookings b JOIN users u ON u.id=b.user_id WHERE b.id=? AND b.status='paid' AND NOT EXISTS(SELECT 1 FROM admissions WHERE booking=b.id AND entered IS NULL) AND u.role='user' AND u.deleted_at IS NULL AND ?>0").bind(crypto.randomUUID(), earned, `Tích điểm vé ${booking.code}`, `earn:${id}`, new Date().toISOString(), id, earned),
            db.prepare("UPDATE users SET points=points+?,lifetime_points=lifetime_points+? WHERE id=? AND role='user' AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM bookings WHERE id=? AND status='paid' AND NOT EXISTS(SELECT 1 FROM admissions WHERE booking=bookings.id AND entered IS NULL))").bind(earned, earned, booking.userId, id),
            db.prepare("UPDATE bookings SET status='checked_in',points_earned=CASE WHEN EXISTS (SELECT 1 FROM users WHERE id=bookings.user_id AND role='user' AND deleted_at IS NULL) THEN ? ELSE 0 END WHERE id=? AND status='paid' AND NOT EXISTS(SELECT 1 FROM admissions WHERE booking=bookings.id AND entered IS NULL)").bind(earned, id),
        ]);
        if (results.slice(0,chosen.length).some(r=>!r.meta.changes))
            throw new HttpError(409, "Trạng thái vé vừa thay đổi.");
    }
    else
        throw new HttpError(400, "Thao tác không hợp lệ.");
    return getBooking(id,false);
}

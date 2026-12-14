import { auditScope, setAuditReason } from './audit-context';
import { EmailVerificationError } from './email-verification';
export class HttpError extends Error {
    status;
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
export async function jsonBody(request) {
    if (Number(request.headers.get("content-length") || 0) > 32000)
        throw new HttpError(413, "Dữ liệu quá lớn.");
    let data;
    try {
        data = await request.json();
    }
    catch {
        throw new HttpError(400, "Dữ liệu JSON không hợp lệ.");
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
        throw new HttpError(400, "Dữ liệu không hợp lệ.");
    setAuditReason(data.reason);
    return data;
}
export function api(handler) {
    return async (request, ...args) => {
        try {
            if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
                const origin = request.headers.get("origin");
                if (origin && new URL(origin).host !== new URL(request.url).host)
                    throw new HttpError(403, "Yêu cầu khác nguồn bị từ chối.");
            }
            const response = await auditScope.run({id:crypto.randomUUID(),operation:`${request.method} ${new URL(request.url).pathname}`.slice(0,400)},()=>handler(request, ...args));
            response.headers.set("Cache-Control", "no-store");
            response.headers.set("X-Content-Type-Options", "nosniff");
            return response;
        }
        catch (error) {
            if (error instanceof HttpError || error instanceof EmailVerificationError)
                return Response.json({ error: error.message }, { status: error.status });
            const violations = {
                promo_invalid:'Mã đã hết lượt, quá hạn hoặc cần tài khoản thành viên. Vui lòng kiểm tra lại.',
                reward_invalid:'Vé thưởng đã dùng hoặc hết hạn.',
                gate_closed:'Ngoài giờ soát vé hoặc ghế đã được soát.',
                food_closed:'Đã hết giờ nhận combo.',
                till_closed:'Hãy nhận ca và mở quỹ trong Vận hành quầy trước khi bán.',
                day_locked:'Ngày đã khóa sổ hoặc vẫn còn quỹ chưa chốt.',
                lot_short:'Lô hàng đã hết hạn hoặc tồn khả dụng không đủ.',
                'insufficient_stock': 'Quà combo đang hết hàng, điểm chưa bị trừ.',
                'inventory': 'Tồn kho không đủ, hãy kiểm tra nguyên liệu.',
                'quantity>=reserved': 'Không đủ hàng để giữ hoặc xuất kho.',
                'shift_overlap': 'Nhân viên đã được xếp ca trùng giờ.',
                'actions.kind': 'Dữ liệu đã thay đổi hoặc không đủ điều kiện. Vui lòng tải lại.',
                'UNIQUE constraint': 'Giao dịch hoặc chứng từ đã được ghi nhận.',
                'CHECK constraint': 'Dữ liệu không phù hợp với quy định.',
                'FOREIGN KEY constraint': 'Không tìm thấy dữ liệu liên quan.',
                cinema_schedule: 'Kiểm tra lịch trùng, 15 phút dọn phòng, phòng bảo trì hoặc phim không được mở bán.',
                cinema_unavailable: 'Suất, ghế hoặc giá vừa thay đổi. Hãy kiểm tra lại trước khi mua.',
                cinema_busy: 'Có ghế đang giữ hoặc vé còn hiệu lực. Hãy xử lý các suất liên quan trước.',
                cinema_combo: 'Combo đã có trong lịch sử đơn, không thể xóa.',
                cinema_member: 'Tài khoản còn vé đang sử dụng hoặc sắp tới. Hãy xử lý trước khi khóa hoặc đổi vai trò.',
            };
            for(const [key,message] of Object.entries(violations))
                if(String(error).includes(key)) return Response.json({error:message},{status:409});
            console.error("Cinema API error", error instanceof Error ? error.message : "Unknown failure");
            return Response.json({ error: "Hệ thống gặp lỗi. Vui lòng thử lại." }, { status: 500 });
        }
    };
}
export function stringField(value, name, min = 1, max = 500) {
    if (typeof value !== "string" || value.trim().length < min || value.length > max)
        throw new HttpError(400, `${name} không hợp lệ.`);
    return value.trim();
}

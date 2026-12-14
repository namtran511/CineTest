# Vận hành CineStar tại một rạp

## Trước khi mở bán

Chạy `npm ci` và `npm run db:init` trên máy phát triển. Đối với bản đang vận hành, sao lưu D1, thử migration trên bản sao và đối chiếu các lịch cũ trước khi triển khai. Hai migration 0012 và 0013 bổ sung ràng buộc và nhật ký. Chúng không tự xóa dữ liệu cũ. Trên production trống, hệ thống chỉ tạo tài khoản quản trị đầu tiên. Admin cần nhập phim, phòng, lịch, combo và ưu đãi. Không bật cổng thanh toán khi còn dữ liệu minh họa.

Có thể rà các xung đột lịch đã tồn tại bằng truy vấn chỉ đọc sau khi áp dụng migration.

```sql
SELECT first_id, second_id FROM screening_conflicts WHERE first_id < second_id;
SELECT id,room_id,start_time FROM live_screenings WHERE age_rating='C';
```

Dùng **Lịch chiếu** để xử lý xung đột. Không cho đặt phim loại C. Với phim giới hạn tuổi, người soát đối chiếu từng người xem. Tài khoản đặt chung không xác định được tuổi của cả nhóm.

## Bán hàng

1. **Bán vé tại quầy** cho phép nhập email thành viên. Đối chiếu email với khách trước khi xác nhận. Để trống khi khách vãng lai và giao mã đơn cho khách. Nhân viên chịu trách nhiệm thu tiền. Thành viên là chủ vé khi đã gắn email.
2. Website gửi tổng tiền đã hiển thị qua `expectedTotal`. Máy chủ luôn tự tính từ cơ sở dữ liệu. Khi lệch tổng, xem lại đơn và xác nhận lại. Production yêu cầu trường này. Client thử nghiệm cũ ở local có thể bỏ qua.
3. **Đơn vé & soát vé** tìm theo mã, tên, email, phim hoặc ghế. Mở mã đơn để xem combo và xác nhận đã giao đủ. Các đơn mới giữ tên và giá combo khi bán. Đơn cũ chỉ có ID vẫn dựa vào danh mục. Không cho xóa combo đã bán. Quà đổi điểm có quy trình riêng.
4. **Vận hành quầy** ghi từng lần chốt theo nhân viên. Số phải thu là tiền mặt đã thu từ lần chốt trước, gồm đơn bồi hoàn bằng vé. Đây không phải doanh thu báo cáo. Nhập tiền thực đếm và ghi lý do nếu lệch. Không bao gồm tiền đầu ca, khoản chi hoặc hoàn tiền ngoài hệ thống. Kiểm tra mã người bán và thời gian trong lịch sử.
5. **Thanh toán SePay** lọc theo mã giao dịch, mã đơn và ngày Việt Nam. Khi đã xử lý bên ngoài, nhập biên nhận. Ghi kết quả không tự phát hành vé hoặc chuyển tiền.

## Bảo trì và xử lý sự cố

- Admin vào **Vận hành quầy** để tạm khóa một ghế hoặc cả phòng, ghi lý do và mở lại sau sửa chữa. Khóa có hiệu lực ngay đến khi mở lại. Xử lý vé còn hiệu lực và ghế đang giữ trước. Nhân viên chỉ xem danh sách bảo trì.
- Hủy một đơn đã thanh toán trước giờ chiếu ít nhất 60 phút với khách hoặc 30 phút với admin. Nhân viên không hủy. Đã giao combo thì liên hệ quầy. Hủy đơn chờ chỉ khôi phục quyền lợi đã tạm giữ và nhả ghế.
- Hủy cả suất tại **Lịch chiếu**. Kiểm tra đúng phòng, thời gian và nội dung thông báo trước khi xác nhận. Hệ thống đóng bán trước, xử lý từng đơn và ngăn soát vé. Nếu bị ngắt, vào **Vận hành quầy** để tiếp tục đến khi không còn đơn. API hủy suất trả trường `remaining` sau mỗi lượt. Không xóa lịch sử đơn. Gửi email thông báo đơn thuần không hủy vé.
- Chính sách áp dụng cho đơn đã thanh toán là một vé thay thế mỗi ghế, gồm đơn giảm 100%. Khôi phục vé thưởng đã dùng trước khi cấp phần còn thiếu. Giữ điểm đã tích sau khi soát nếu rạp gặp sự cố. Với khách vãng lai, đối chiếu mã đơn, giao vé thay thế ngoài hệ thống và lưu số biên nhận tại **Vận hành quầy**. Thao tác này không tự phát hành mã QR hay tự trả tiền.
- Tài khoản khách còn vé đang hoặc sắp chiếu không được đổi vai trò hay vô hiệu hóa. Rà cả số dư, quà chưa nhận và giao dịch cần đối soát trước khi thực hiện.

## Kiểm thử

Chạy `npm run check`, `npm run lint`, `npm run build`. Dùng server local cổng 5173 và CSDL thử riêng để chạy `npm run test:operations` trong chế độ demo, không cấu hình email, ngân hàng hoặc Gemini thật. Bộ kiểm thử tạo tài khoản, bán vé, giao hàng, chốt ca, hủy vì sự cố và dọn dữ liệu khi thành công. Nhật ký bất biến được giữ. Bộ API SePay dùng khóa thử riêng theo [hướng dẫn](SEPAY.md).

Xem thêm [Nâng cấp nghiệp vụ một rạp](NANG-CAP.md) cho schema từ 0014, quyền vị trí, chính sách, quỹ và phục hồi.

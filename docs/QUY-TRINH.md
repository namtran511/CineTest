# Vận hành một rạp sau khi nâng cấp 0019–0022

## Thiết lập

Trên máy phát triển, dùng Node.js 22.13 trở lên. Chạy `npm ci`, `npm run db:init`, rồi `npm run dev`. Thử trên D1 local trước. Khi nâng cấp dữ liệu thật, sao lưu D1, dừng ghi, thử trên bản sao, kiểm tra số dư quỹ, đơn đang chờ và khóa ngoại. Giữ nguyên thứ tự bốn migration. Kiểm tra cron 5 phút. Không chạy bộ thử nghiệp vụ trên dữ liệu thật.

Các quy tắc mặc định dưới đây cần chủ rạp xác nhận trước khi mở bán. Đổi vé và hoàn tiền toàn đơn vẫn do admin bật ở **Vận hành quầy**. Tài khoản tạo hồ sơ không tự duyệt.

## Ví dụ tính tiền

Khách trả 50.000đ tiền ghế và 30.000đ tiền bắp. Khi hủy hợp lệ trước lúc chuẩn bị, thành viên nhận vé bồi hoàn có hạn 90 ngày, tối đa 50.000đ. Rạp ghi riêng hồ sơ hoàn 30.000đ cho kế toán. Nếu dùng vé này mua ghế VIP 150.000đ, khách thanh toán thêm 100.000đ. Với ghế 40.000đ, phần dư 10.000đ không được giữ lại.

- Ghế miễn phí không phát sinh vé bồi hoàn mới. Khôi phục điểm, quyền lợi sinh nhật và vé thưởng đã dùng khi hủy toàn bộ đơn. Vé cũ không bị gán hạn mức hồi tố. Cần giữ nguyên hạn ban đầu của vé đã dùng.
- Đơn cũ thiếu dòng giá hoặc khách vãng lai cần đối chiếu tại quầy. Kiểm tra hồ sơ combo để không chi hai lần. Ghi nhận chứng từ khi chi thực tế. Hệ thống không tự chuyển tiền đi.
- Mã khuyến mãi có ngày bắt đầu và ngày kết thúc tính cả ngày theo giờ Việt Nam. Các giới hạn bằng 0 nghĩa là không giới hạn. Giới hạn theo thành viên yêu cầu xác định tài khoản khách. Đơn chờ thanh toán chiếm lượt, hủy hoặc hết hạn trả lượt.
- **Vé của tôi → Quản lý vé** hiển thị số tiền và các thao tác còn hợp lệ. Trả một phần chỉ dành cho đơn thành viên nguyên giá có dòng giá, còn ít nhất 60 phút, chưa đổi, chưa sử dụng và chưa chuẩn bị combo. Giữ ít nhất một ghế, trả cả cặp ghế đôi. Sau khi trả một phần, không yêu cầu hoàn tiền toàn đơn.
- Đổi cùng suất có thể giữ một số ghế cũ, chỉ khóa ghế mới. Chuyển suất cần chọn lại đủ số ghế cùng phim. QR cũ hết hiệu lực khi đổi thành công. Phí và giới hạn theo cấu hình. Tiền chênh lệch dương được xác nhận khi SePay ghi nhận đủ tiền trong hạn. Nếu chưa có mã mới thì kiểm tra trạng thái trước khi thao tác tiếp. Giữ chứng từ chuyển tiền muộn để đối soát.
- Khi duyệt hoàn toàn đơn, hệ thống hủy quyền vào rạp. Khi chưa duyệt, khách có thể rút yêu cầu. Từ lúc còn dưới 30 phút trước giờ chiếu, hồ sơ chưa duyệt hết hạn khi chạy tác vụ định kỳ hoặc kiểm tra đơn. Vé được mở lại nếu chưa hủy.
- Thời gian soát vé từ 30 phút trước tới tối đa 30 phút sau giờ bắt đầu, luôn trước khi phim kết thúc. Dùng mã ghế để tra cứu, kiểm tra độ tuổi rồi xác nhận người vào. Camera cần HTTPS hoặc localhost, quyền truy cập và trình duyệt hỗ trợ BarcodeDetector. Có thể nhập mã thay thế.
- Với đơn có người vào, cộng một lần theo tổng thực trả, làm tròn xuống mỗi 10.000đ một điểm. Nếu thiếu người, xử lý vào cuối suất. Ghế vắng mặt vẫn không có lượt vào. Đơn không có người vào không được tích điểm hoặc đánh giá.

## Quầy, nhân viên và kho

1. Quản lý gán quyền và lập lịch. Nhân viên bán vé mở quỹ trên đúng ca đang diễn ra. Admin có thể mở quỹ trực tiếp. Nếu còn tiền chưa chốt từ bản cũ, đối chiếu và chốt trước. Ca bán vé tự ghi giờ khi mở và chốt. Các vị trí khác chấm công trong **Chấm công & biên bản bàn giao**.
2. Bán riêng bắp nước trong **Vận hành quầy**. Thu tiền mặt và giao tại chỗ. Giao dịch đi vào quỹ, báo cáo và sổ kho nếu có công thức. Với combo kèm vé, chỉ bấm bắt đầu chuẩn bị khi thực sự xuất nguyên liệu. Nếu giao ngay, xác nhận giao đủ một lần.
3. Hết phim, hàng chưa làm được nhả kho, hàng đã làm nhưng chưa nhận ghi hao hụt. Không tự ghi đã giao hoặc tự hoàn tiền cho khách vắng. Hồ sơ cần xử lý riêng do quầy đối chiếu.
4. Khai báo nguyên liệu và công thức trước khi bán. Nhập lô trong **Nhà cung cấp & lô nguyên liệu**. Cảnh báo trước 7 ngày. Hệ thống ưu tiên lô còn hạn gần nhất rồi đến hàng không có lô. Hàng hết hạn cần lập phiếu hủy. Nếu không đủ hàng để giữ cho các đơn đã bán, nhập bổ sung trước. Giá vốn theo đơn giá chuẩn tại thời điểm giữ, không phải bình quân giá nhập từng lô.
5. Chốt tiền mặt thực đếm, ghi lý do chênh lệch, quản lý khác xác nhận. Nhập email người nhận biên bản, người nhận xác nhận sau khi kiểm đếm. Biên bản không tự chuyển số tiền sang quỹ mới.
6. Admin khóa ngày đã qua khi quỹ đã chốt, lệch đã xác nhận, không còn phiếu chi chưa duyệt hoặc tiền chưa đối soát thuộc diện kiểm tra. Bản chốt lưu số liệu tại thời điểm khóa, chặn phiếu chi lùi vào ngày đó. Sổ bán hàng và số liệu hiện thời có thể thay đổi khi đối soát muộn. Xem dòng tiền, khoản chờ chi và giá vốn thiếu trước khi kết luận về lợi nhuận.

## Kiểm tra

- Không cần máy chủ cho `npm run test:upgrade`, `npm run test:lifecycle`, `npm run test:sepay` và `npm run test:email`.
- Trên D1 demo riêng, chạy `npm run build` và `npm run start -- --port 5173`. Dùng terminal khác chạy `npm run test:smoke`, `npm run test:operations`, `npm run test:checkin`. Chỉ chạy `CINESTAR_DISPOSABLE_DB=yes npm run test:work` trên bản có thể bỏ đi vì bộ này thay đổi cấu hình và tạo giao dịch. Không dùng khóa ngân hàng hoặc email thật.

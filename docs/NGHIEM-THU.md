# CineStar · Kết quả kiểm tra trước phát hành

Mã nền main dec214c. Môi trường phát triển Node 24.22.3, npm 11.19.1, Wrangler local, Chrome headless và SQLite. Không phát hành. Các kết quả dưới đây chỉ có giá trị trong phạm vi đã thử. Không dùng xác nhận chuyển tiền hoặc email thực. Phạm vi một rạp.

|Mục|Trạng thái|Kết quả và giới hạn|
|---|---|---|
|1. Vị trí|Đã kiểm chứng|auth.js, duties.js, Work. Đổi tài khoản đang đăng nhập sang chỉ soát. API sửa kho, duyệt tiền, analytics bị từ chối. Luồng quản lý tài khoản và kiểm toán cũ có test riêng. Chưa kiểm tra mọi tổ hợp quyền.|
|2. Đặt lại mật khẩu|Đã kiểm chứng|Reset, auth/reset, email-verification. Dùng Resend mô phỏng. Thử gửi lại, hết hạn, dùng lại, hai xác nhận cùng mã, xác minh mật khẩu mới, phiên và thông báo. Không xác nhận khả năng gửi tới hộp thư thật.|
|3. Giá|Đã kiểm chứng|pricing.js, Work, CustomerApp, ManagementApp. Kiểm tra khung giờ, ngày lễ cuối tuần, phân bổ và vé thưởng, cặp, đổi tổng. Đơn cũ thiếu dòng chỉ hiện tổng gốc.|
|4. Kho|Đã kiểm chứng|0015, 0018 và Work. Tranh phần cuối và giao hai lần, kiểm tra tồn khi hủy sự cố. Quà combo có định lượng hết hàng không trừ điểm. Thử hết hàng sau đổi điểm, bổ sung lại và giao đồng thời, chỉ một lần thành công.|
|5. Hoàn|Đã kiểm chứng|work/route.js, Work, TicketDesk. Duyệt và ghi chi hai lần chỉ một lần thành công. Đơn chuyển sang bồi thường bằng tiền. Chỉ hỗ trợ hoàn tiền toàn đơn nguyên giá hoặc phần chênh lệch. Chứng từ do người có quyền kiểm tra thủ công.|
|6. Đổi|Đã kiểm chứng|TicketDesk, swaps, sepay.js. Đổi ngang giá qua API. Chênh dương, âm và tiền muộn kiểm tra bằng SQLite và webhook mô phỏng. Chưa kiểm tra xuyên suốt trình duyệt và ngân hàng. Chỉ đổi toàn bộ sang ghế trống.|
|7. Soát nhóm|Đã kiểm chứng|admissions, bookings.js. Tranh cùng hai ghế, sau đó vào nốt hai ghế. 430.000đ tích 43 điểm đúng một lần. Phân loại tuổi cần nhân viên đối chiếu thực tế.|
|8. Ca|Đã kiểm chứng|WeekRoster, Work, Operations, roster.js và drawer. Thử ca đêm, đổi người, lịch cá nhân, khoảng trống, lặp 7 ngày và hủy ghi cả tuần khi một ngày trùng. Quỹ dự kiến 1.600.000đ kể cả khi nhận riêng 300.000đ qua ngân hàng. D1 từ chối tự xác nhận lệch, xác nhận và chốt trùng. Điều chỉnh 1.000đ được ghi ở ca kế tiếp.|
|9. Lịch hàng loạt|Đã kiểm chứng|schedule.js, Work, batches. Gửi lại cùng khóa không tạo thêm suất, kiểm tra mốc 21:14 và 21:15. Chưa thử hết sao chép và hủy đợt trong trình duyệt.|
|10. Báo cáo|Đã kiểm chứng|ledger.js, analytics.js, analytics-excel.js, AdminAnalytics. Thử 2.000.000đ thu thuần − 300.000đ giá vốn − 500.000đ chi phí = 1.200.000đ. Đọc lại bằng openpyxl, khớp 9 chỉ tiêu và 5 mục đối chiếu với API. Cộng lại dòng chứng từ khớp thu, hoàn, giá vốn và chi phí. Chưa thể xác định chi phí chưa nhập hoặc ngày chuyển tiền thực tế nếu thiếu chứng từ.|
|11. In|Đã kiểm chứng|TicketDesk, prints. PDF 58/80 mm có hai mã khác nhau và giữ nguyên khi in lại. Biên nhận có tổng 2.000.000đ. Chưa kiểm chứng thiết bị nhiệt, trình điều khiển, sự cố thiết bị và hóa đơn điện tử.|
|12. Chuỗi|Tắt theo phạm vi|Không tạo chi nhánh hoặc bước chọn rạp.|

## Kiểm tra nền và hồi quy

npm ci thành công. Kiểm tra cú pháp nền 158 tệp đạt. Sau nâng cấp, npm run db:init đến 0018 và chạy lại không còn migration mới. Thử Wrangler D1 local khác với dữ liệu giả lập nạp sau 0013. Sau nâng cấp còn 1.500.000đ, ba quyền ghế, hai đã vào và không có vi phạm khóa ngoại. SQLite trong bộ test-upgrade kiểm tra độc lập.

Đã chạy lại 13 bộ trong package.json trên mã cuối. Cả 13 bộ đều có lượt đạt. Số liệu là số kiểm tra do từng script báo, không cộng thành số kịch bản độc lập. Các bộ API dùng bản Worker được tạo bởi npm run build. Bốn bộ reviews, membership, email-api và audit đã chạy lại qua Miniflare trực tiếp với cùng bản Worker và D1 local sau khi gặp lỗi kết nối Wrangler. Bộ sepay-api chạy trên một bản sao D1 riêng ở cổng 5175 với khóa QA tạm. Bộ email, sepay và ai chạy trực tiếp bằng Node. Bản build:cloudflare mới kiểm tra biên dịch.

|npm run test:…|Kết quả|
|---|---|
|smoke|47|
|checkin|10|
|seat-holds|42|
|reviews|70|
|membership|130|
|ai|43, không gọi Gemini|
|email|40, mô phỏng|
|email-api|24, tắt gửi|
|sepay|48, SQLite và HMAC giả lập|
|sepay-api|40, giả lập webhook trên D1 local, kiểm tra tiền đến muộn và ghi nhận xử lý một lần|
|analytics|50, có đọc lại XLSX|
|audit|44|
|operations|Đạt luồng quầy, giá, lịch và tiếp tục xử lý sự cố|

Các lượt đầu có lỗi server chưa sẵn sàng, socket đóng và SQLite bận khi truy cập cùng tệp từ nhiều tiến trình. Chạy lại tuần tự sau khi bootstrap sẵn sàng. Một số lượt dùng Node preload thêm Connection: close vào fetch loopback, không đổi tiêu chí kiểm tra. Lỗi parser Wrangler ở migration 0015 đã sửa trước khi áp dụng thành công. Sửa lỗi câu SQL ghi hủy khi chạy lại bài thử mở rộng. Kiểm tra điểm qua chủ đơn sau khi giới hạn dữ liệu nhân viên soát. Sửa hiển thị dòng giá sau đổi khi thiếu số giảm từng ghế, thêm kiểm tra cộng lại bằng tổng. Truy vấn Excel ban đầu chạy trên SQLite nhưng lỗi 500 ở D1 do quá nhiều nhánh UNION. Đã tách truy vấn và thử lại D1, cả API và Excel đều trả 200. Khi chạy đồng thời nhiều bản Wrangler, một số yêu cầu gặp 503 do Worker khởi động lại. Đã tách registry local và chạy lại bộ bị ảnh hưởng. Không cấu hình tự gửi lại lệnh chi tiền.

## Bản dựng và đối chiếu sau giao dịch

- npm run check đạt 170 tệp JS/JSX. npm run lint không có lỗi, còn 16 cảnh báo về ảnh và ref. npm run build và npm run build:cloudflare đều báo Build complete, có cảnh báo kích thước gói và vinext chưa phân loại tĩnh được một số route. Chưa chạy deploy.
- node scripts/test-upgrade.mjs kiểm tra schema cũ, lịch, quỹ, khung giờ qua đêm, ngày chi, khoản SePay chờ xử lý và lượt hoàn cũ theo nhật ký. CINESTAR_DISPOSABLE_DB=yes CINESTAR_QA_PORT=5174 node scripts/test-work.mjs chạy trên bản Worker cục bộ với D1 riêng. Bản thử chỉ dùng tài khoản giả lập.
- Đơn nhóm 430.000đ và combo cuối. Hai yêu cầu tranh hàng chỉ một đơn thành công. Đổi bốn ghế, thử mã cũ, in và in lại thành tám dòng in, giao hàng một lần. Hai máy tranh cùng lượt vào, ghi hai lượt rồi thêm hai lượt, nhận 43 điểm. Đơn tiếp tục đi vào kịch bản hủy suất.
- Giao dịch đến sau hết hạn dùng webhook ký thử. Không khôi phục ghế, không tạo email vé, điểm hoặc hàng phải giao. Từ chối staff đối soát. Admin xử lý, lần thứ hai bị từ chối. Đếm được một bản ghi kiểm toán và tiền chưa phân bổ giảm đúng một lần.
- Hủy suất có đơn trên và đơn 200.000đ đã vào một trên hai ghế. Tiếp tục yêu cầu hủy qua API cho đến khi còn 0, gọi lại vẫn 0. Kiểm tra trực tiếp D1 local thấy không còn ghế bán, giữ nguyên 4 và 1 lượt đã vào, 43 và 0 điểm, 4 và 2 vé bồi thường. Giữ nguyên một dòng hàng đã xuất. Hồ sơ hoàn riêng 100.000đ không nhận thêm vé. Khóa ngoại và giới hạn tồn hợp lệ. Tài khoản QA chưa xác minh không được thêm thư vào hàng đợi. Hàng đợi cho tài khoản đã xác minh và gửi thư được thử riêng, không có thư thật. Đây là thử gián đoạn giữa các bước xử lý, chưa cưỡng bức dừng tiến trình giữa một giao dịch D1.
- Đối chiếu theo kỳ lấy ngày tại Việt Nam. Hoàn cũ dùng ngày ghi nhận trong nhật ký nếu có, hồ sơ thiếu ngày tách riêng. Dữ liệu thử không đại diện cho lợi nhuận thực tế của rạp. Xem NANG-CAP.md về quy tắc và giới hạn xuất 10.000 dòng chứng từ.


## Việc cần chủ rạp chốt

Xác nhận hạn và phí đổi, quy tắc miễn ghế đắt trước, phạm vi hoàn tiền, nhóm duyệt, định mức ca, giá vốn chuẩn, định lượng quà và cách xử lý chênh lệch quỹ. Chưa bật chính sách mới mặc định. Cần chạy thử tại quầy với thiết bị, đối chiếu ngân hàng độc lập, kiểm tra tiếp khả năng phục hồi mất mạng và duyệt quy trình trước phát hành. Đặc biệt rà soát nghĩa vụ khi hồ sơ treo qua hạn đổi hoặc hoàn, dữ liệu đơn cũ, các ca đã chốt và hàng chưa bàn giao. Cần diễn tập thêm các chuỗi tình huống với tài khoản đã xác minh, máy quầy và dữ liệu ngân hàng trước khi mở bán. Không suy ra đã có nghiệm thu sản xuất từ kết quả cục bộ.

Bài thử lợi nhuận phát hiện phiếu chi ghi lúc 12 giờ trưa bị bỏ sót khi xem báo cáo vào đầu ngày Việt Nam. Đã chuyển mốc ghi về đầu ngày và so sánh ngày Việt Nam cho phiếu cũ. Ngày phiếu quyết định kỳ hạch toán, chỉ tính phiếu đã được duyệt. Kỳ chưa bắt đầu vẫn phải bằng không.

Lệnh kiểm tra thêm gồm node scripts/test-upgrade.mjs và CINESTAR_DISPOSABLE_DB=yes node scripts/test-work.mjs. Để thử trên bản sao D1 ở cổng 5174, thêm CINESTAR_QA_PORT=5174. Không sử dụng bản sao đó để tiếp nhận giao dịch thật.

## Giao diện và giấy in

Chạy Playwright Chromium headless, chỉ cho phép truy cập server loopback. Đăng nhập thử qua API dùng cookie thật của D1 local. Ảnh Đăng nhập, Vé của tôi, Vận hành quầy của staff và admin ở 360, 768, 1440 px. Kiểm tra độ rộng tài liệu bằng độ rộng viewport ở 12 tổ hợp trên, có thử Tab. Thử thêm lịch tuần trên nền sáng ở ba kích thước, chạm chuyển tuần và xóa cookie để xác nhận thông báo hết phiên. Không có lỗi JavaScript ghi nhận ở những lượt trên. Chưa bao phủ mọi modal, tổ hợp chủ đề, trình đọc màn hình, tương phản hay thiết bị cảm ứng thực.

Thử thao tác in ở chi tiết đơn. Bắt nội dung HTML tại thời điểm gọi window.print và dùng Chromium kết xuất PDF với CSS in của ứng dụng. Khổ 58 và 80 mm đều ra hai trang cho hai ghế. Giải mã từ PDF bằng ZXing, cả hai mã đúng nội dung chữ và không đổi khi in lại. Kiểm tra có chữ “Bản in lại” và biên nhận 80 mm một trang, tổng 2.000.000đ. Đây là mô phỏng khâu in, không có máy in hay thiết bị quét tại cửa. Vé thử không có giá trị sử dụng.

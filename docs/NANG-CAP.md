# Kế hoạch và vận hành một rạp

Đối chiếu main dec214c, cây sạch, 0013. KIEM-THU và EMAIL mô tả một số kết quả thời demo, README còn nói giao quà bởi admin. Dùng mã hiện hành cùng VAN-HANH và SEPAY làm chuẩn. Giữ luồng hold → booking và booked_seats → xác nhận SePay hoặc quầy → soát → điểm và review → báo cáo. Hủy sự cố giữ điểm và bồi thường từng ghế.

|Mục|Đã có|Thiếu và dữ liệu cần thêm|Rủi ro và tiêu chí đạt|
|---|---|---|---|
|1|role|quyền nhân viên|đổi quyền có hiệu lực ngay|
|2|OTP email|mã reset|một lần, thu hồi phiên|
|3|giá suất|quy tắc, dòng tiền|đủ cặp, khớp tổng|
|4|giao combo|định lượng, giữ, xuất|không âm hoặc xuất trùng|
|5|bồi thường|hồ sơ chi|không vừa cấp vé vừa chi|
|6|giữ ghế|yêu cầu đổi|thất bại còn vé cũ|
|7|soát đơn|lượt từng ghế|điểm một lần khi đủ|
|8|chốt quầy|lịch và biến động quỹ|không lẫn ca|
|9|trigger lịch|đợt tạo|không chồng lịch|
|10|Excel|chi phí và giá vốn|khớp dòng tiền|
|11|mã đơn|lịch sử in|in lại giữ mã|
|12|một rạp|tắt|nếu mở chuỗi thêm khóa rạp, phân vùng quyền, đối chiếu trước chuyển|

## Phân quyền và thao tác

Admin gán nhiều vị trí tại **Vận hành quầy → Quyền nhân viên**. API đọc lại quyền từ D1 mỗi yêu cầu. Tải lại trang đang mở sau khi sửa để đồng bộ menu. Tài khoản staff cũ giữ bán, soát, giao. Những quyền khác cần cấp riêng. Admin có toàn bộ quyền nhưng không duyệt phiếu chi hoặc hồ sơ hoàn do mình lập. Cần ít nhất hai người cho các luồng đó.

|Vị trí|Xem|Tạo hoặc sửa|Duyệt|Thực hiện và in|Xuất|
|---|---|---|---|---|---|
|Khách|Đơn của mình|Giữ ghế, mua, yêu cầu đổi hoặc hoàn|Không|Hủy theo hạn, xác nhận đổi|Không|
|Bán vé|Đơn, thành viên, quỹ cá nhân|Bán, nhập ngày sinh có lý do, mở ca, đề nghị xử lý vé|Không|In lần đầu, chốt, giao bồi thường tại quầy|Không|
|Soát vé|Tra chính xác mã đơn hoặc mã ghế|Không|Không|Đối chiếu tuổi rồi soát từng người hoặc toàn bộ|Không|
|Giao hàng|Tra mã, combo, danh sách quà|Không|Không|Giao một lần|Không|
|Kho|Tồn, giữ, khả dụng, phiếu|Hàng, định lượng|Không|Nhập, xuất, hao, kiểm kê|Không|
|Quản lý ca|Lịch và lệch quỹ|Phân ca|Đổi ca, xác nhận lệch của người khác|Chốt cá nhân|Không|
|Kế toán|Phiếu chi, hồ sơ hoàn|Chi, bút toán đảo|Chi của người khác|Xác nhận chứng từ và chốt quỹ|Không|
|Duyệt hoàn|Hồ sơ|Không|Hoàn của người khác|Không|Không|
|In lại cùng Bán vé|Đơn|Không|Không|In lại với mã cũ|Không|
|Admin|Toàn rạp|Cấu hình, lịch, quyền|Theo phân tách ở trên|Gồm đối soát SePay|Excel tổng quan|

Ở màn hình đăng nhập chọn **Quên mật khẩu?**. Cấu hình Resend theo EMAIL.md. Mã dùng HMAC với EMAIL_CODE_SECRET và định danh ngẫu nhiên, giới hạn 5 lần gửi mỗi email và 30 lần mỗi IP trong một giờ, 60 giây gửi lại, 5 lần thử, 10 phút. Mã được gửi trực tiếp giống OTP đăng ký. Thông báo sau khi đổi đi qua email_outbox với loại incident và tiền tố security để tương thích CHECK cũ. Không đọc mã cho người khác. Người chưa xác minh cần liên hệ rạp để xác minh danh tính.

## Các quyết định mặc định cần chủ rạp duyệt

- Cấu hình **Hạng ghế & bảng giá** theo phòng. Giá theo từng chỗ kể cả ghế đôi, mỗi cặp hai ghế liền nhau lẻ rồi chẵn trên cùng hàng, chiếm hai chỗ trong giới hạn 8. Ngày Việt Nam xác định bằng giờ bắt đầu. Lễ thay thứ trong tuần. Khoảng ngày gồm hai đầu, khung giờ gồm đầu và loại cuối. Quy tắc toàn rạp theo hạng có ưu tiên cao nhất thắng. Không có quy tắc dùng giá suất. Vé thưởng áp vào ghế đắt nhất trước. Giảm còn lại phân bổ theo tổng lũy kế làm tròn. Không suy diễn dòng tiền bị thiếu trên đơn cũ.
- Trước khi chuyển một combo sang quản lý kho, kiểm kê thực tế, trừ riêng hàng dành cho các đơn cũ chưa giao, nhập số khả dụng bằng phiếu đầu kỳ, khai báo đầy đủ nguyên liệu khi dừng bán tạm thời. Số lượng nguyên theo đơn vị nhỏ nhất. Giá vốn chuẩn tại lúc giữ. Combo chưa gắn công thức vẫn bán như cũ. Đơn trước khi bật không tự trừ hàng. Quà combo kiểm tra khi đổi điểm, xuất khi nhận, không giữ hàng vô thời hạn. Nếu hết khi nhận, mã vẫn còn và phải bổ sung hàng. Đừng xóa nguyên liệu cuối cùng của công thức khi vẫn cần theo dõi kho.
- Mặc định đổi và hoàn bằng tiền đều tắt. Đề xuất thử hạn đổi 60 phút, 1 lần, 0 phí, chỉ cùng suất. Đổi cả đơn cùng phim, cùng số chỗ, toàn bộ ghế mới phải còn trống. Không tự đổi đơn có ưu đãi hoặc thiếu dòng giá. Khách vào **Vé của tôi → Chi tiết từng ghế**. Đơn gốc còn hiệu lực trong thời gian giữ. Khi có tiền bổ sung, chuyển đúng mã riêng rồi xác nhận trước hạn. Quá hạn hoặc lỗi cần xem lại đơn và sổ SePay trước khi thực hiện tiếp. Liên hệ quầy nếu không nhận được vé mới. Xử lý khoản đến muộn, lệch, thừa và trùng qua Thanh toán SePay. Không gửi lại tiền để thử.
- Hoàn nguyên đơn chỉ với đơn nguyên giá đã thu, chưa đổi, chưa dùng, chưa giao và còn hạn. Yêu cầu khóa các thao tác cạnh tranh, duyệt mới hủy quyền vào. Từ chối giữ vé. Chênh lệch âm khi đổi tạo nghĩa vụ riêng phải duyệt. Kế toán thực hiện bên ngoài, đối chiếu ngân hàng hoặc quỹ rồi nhập mã chứng từ duy nhất. Không nhập số tài khoản hay thông tin cá nhân vào ghi chú. Trạng thái thất bại hoặc cần đối soát không đồng nghĩa có thể chi lại. Rà soát thủ công trước khi tiếp tục. Các đơn cũ refund_status=pending vẫn xử lý ở Thanh toán SePay.
- Tại **Đơn vé & soát vé**, mở mã, kiểm tra từng người theo phân loại tuổi, chọn ghế để soát. Chỉ khi đủ người mới cộng điểm và chuyển checked_in. Chỉ đánh giá sau khi kết thúc. Hủy sự cố giữ lịch sử vào và điểm đã ghi. In qua trình duyệt, chọn đúng khổ, tắt đầu chân trang, tỉ lệ 100%. Mở bản in đã được ghi nhận là một lượt in, kể cả khi người dùng hủy hộp thoại. Biên nhận không thay hóa đơn điện tử.
- Lập lịch ca theo giờ Việt Nam, chọn ngày kết thúc hôm sau nếu qua đêm. Chọn lặp 1–7 ngày liên tiếp, mỗi ca tối đa 24 giờ. Nếu một ngày bị trùng thì cả đợt không được ghi. Lịch tuần bắt đầu từ thứ Hai. Chọn vị trí và khoảng giờ để xem các khoảng thiếu người trong từng ngày. Định mức chung do admin cấu hình. Khung so sánh mặc định 09:00–23:00 chỉ dùng để tra cứu, không phải giờ bán. Ca không còn đúng quyền sẽ bị loại khỏi số người có thể làm việc. Mở quỹ trước khi bán. Quỹ dự kiến = đầu ca + tiền bán tại quầy + thu bổ sung − hoàn tiền mặt − chi tiền mặt − tiền nộp bớt. Chuyển khoản không vào quỹ. Chênh lệch phải giải trình, quản lý khác xác nhận sau chốt. Giao dịch sau chốt đi vào ca sau. Không sửa chứng từ gốc. Phiếu chi sai lập đảo, duyệt riêng rồi lập lại. Chi tiền mặt tính cho người duyệt.
- Lịch chiếu hàng loạt ở Vận hành quầy. Xem trước tối đa 62 ngày, lưu tối đa 25 suất mỗi đợt. Sao chép các suất của phòng đúng 7 ngày trước. Hủy đợt chỉ bỏ các suất chưa có giao dịch hoặc giữ ghế.
- Tổng quan và Excel giữ doanh thu theo ngày đặt và trạng thái hiện tại. Phần dòng tiền cùng kỳ tính tiền thu ban đầu kể cả khi bồi thường bằng vé, cộng chênh dương tại lúc đổi thành công, trừ hoàn đã chi trong kỳ. Xem mục Khoản cần đối chiếu. Với giao dịch đến đúng tài khoản, kiểm tra khoản chưa phân bổ theo ngày nhận, kể cả khoản đổi vé chưa hoàn tất. Sai ngân hàng, sai tài khoản và chuyển đi xem riêng ở Thanh toán SePay. Đơn cũ thiếu ngày thu hoặc ngày xác nhận hoàn chỉ được thống kê riêng theo ngày đặt. Nếu có nhật ký chuyển từ chờ hoàn sang đã hoàn, dùng ngày xác nhận trên nhật ký cho hồ sơ cũ. Đây có thể khác ngày ghi nợ ngân hàng. Hồ sơ hoàn mới dùng ngày xác nhận đã chi. Trang Chung tu trong Excel liệt kê mã tham chiếu từng dòng. Đối chiếu tổng Thu vé + Thu đổi vé, trừ Hoàn và Hoàn cũ theo xác nhận. Bút toán đảo có số âm. Mỗi lần xuất tối đa 10.000 dòng chứng từ, cần thu hẹp kỳ nếu vượt số này. Không trừ lại ưu đãi. Giá vốn xuất theo ngày giao. Chi phí theo ngày ghi trên phiếu sau khi được duyệt, không nhập tiền mua nguyên liệu thành chi phí thứ hai. Ước tính theo dòng tiền, không phải báo cáo kế toán dồn tích. Thiếu giá vốn hoặc phiếu chi làm ước tính cao hơn thực tế.

## Chuyển trạng thái và phục hồi

|Đối tượng|Tác nhân, điều kiện và chuyển trạng thái|Khi gián đoạn|
|---|---|---|
|Đơn|Khách hoặc quầy giữ → chờ hoặc đã thu → đủ lượt vào. Hủy khi còn hạn hoặc admin hủy suất|Tra mã và ghế. Tiếp tục hủy suất qua Vận hành quầy|
|Ghế|Cấp mã khi tạo đơn, chỉ soát sau trả tiền. Chưa vào → đã vào. Hủy hoặc đổi vô hiệu mã cũ|Tra mã mới, không phát hành lượt khác|
|Thu|Webhook hợp lệ → khớp hoặc đối soát theo mã giao dịch duy nhất|Tra sổ SePay, không khôi phục đơn hết hạn|
|Đổi|Khách hoặc quầy giữ mới → xác nhận đủ tiền hoặc hết hạn, bỏ, hủy sự cố|Tra đơn và mã thu thêm. Không đổi được thì kiểm tra tiền thừa|
|Hoàn|Đề nghị → từ chối hoặc chờ chi → thất bại, đối soát hoặc đã chi|Tra hồ sơ và chứng từ trước khi chi|
|Kho|Đơn giữ → xuất khi giao hoặc nhả khi hết hạn/hủy trước giao|Đối chiếu allocations, không tự nhập lại hàng đã giao|
|Ca|Quản lý phân công → quầy mở, phát sinh, chốt → xác nhận lệch nếu có|Đọc lại lịch sử chốt trước khi ghi lần nữa|

## Nâng cấp và khôi phục

1. Tách môi trường thử. Sao lưu D1 và ghi mốc khôi phục, phiên bản Worker, mã nguồn, các biến cấu hình và mốc webhook cuối. Thử đọc lại bản sao trước khi đổi. Không đưa bí mật vào mã nguồn.
2. Đối chiếu số đơn, tổng tiền theo trạng thái, ghế đã bán, điểm, email chờ và sổ thu. Kiểm tra PRAGMA foreign_key_check và screening_conflicts. Tạm dừng bán, bảo toàn các webhook chưa xử lý và đợi các lệnh đang chạy hoàn tất.
3. Thử theo thứ tự 0014–0018 bằng npm run db:init trên bản local sạch và bản sao. Chạy lại để kiểm tra không áp dụng trùng. Migration SQL là nguồn chuẩn cho view, trigger, CHECK và chỉ mục riêng phần. Không tự sinh lại các migration đã chạy.
4. Trước phát hành thật cần phê duyệt riêng, kế hoạch kiểm soát chênh lệch và xác minh bằng thiết bị thực. Sau nâng cấp kiểm tra số liệu như bước 2, mã cũ đã soát, quyền, cron, hàng đợi email, giao dịch chờ và xuất Excel. Mở bán lại theo giai đoạn.
5. Khi có lỗi tắt đổi và hoàn, dừng ghi, lưu thêm bản sao có giao dịch mới. Không nạp đè bản sao cũ. Khôi phục vào D1 riêng, so sánh phần phát sinh theo ID đơn, giao dịch, quyền ghế, phiếu kho, điểm và email. Ưu tiên sửa tiến trên schema mới. Chỉ chuyển về Worker tương thích sau khi đối chiếu, phát lại sự kiện chưa xử lý theo khóa chống trùng và xác nhận không mất giao dịch.

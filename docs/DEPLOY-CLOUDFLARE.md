# CineTest trên Cloudflare Workers

Nguồn triển khai là nhánh main của namtran511/CineTest. Worker cinetest dùng địa chỉ https://cinetest.<subdomain>.workers.dev của tài khoản Cloudflare. Bật tên miền phụ workers.dev trước lần phát hành đầu tiên.

## GitHub Actions

Workflow [Deploy CineTest](https://github.com/namtran511/CineTest/actions/workflows/cinetest.yml) tự chạy khi có commit trên main. Không bật thêm Workers Builds cho cùng Worker.

Trong [Actions Secrets](https://github.com/namtran511/CineTest/settings/secrets/actions), chỉ cần thêm CLOUDFLARE_API_TOKEN cho bản CineTest đã khởi tạo. Wrangler tự chọn tài khoản khi token chỉ truy cập được một tài khoản. Nếu token có quyền trên nhiều tài khoản, thêm CLOUDFLARE_ACCOUNT_ID. Hai biến INITIAL_ADMIN chỉ cần khi khởi tạo cơ sở dữ liệu mới.

| Tên | Giá trị |
| --- | --- |
| CLOUDFLARE_ACCOUNT_ID | ID tài khoản Cloudflare có miền phụ workers.dev |
| CLOUDFLARE_API_TOKEN | Token giới hạn ở tài khoản đích, quyền Workers Scripts Edit và D1 Edit |
| INITIAL_ADMIN_EMAIL | Email đăng nhập quản trị viên lần đầu |
| INITIAL_ADMIN_PASSWORD | Mật khẩu riêng từ 16 đến 128 ký tự, không có khoảng trắng đầu hoặc cuối |

Sau khi thêm token, chọn Run workflow trên main để đồng bộ ngay. Tập lệnh gửi hai biến INITIAL_ADMIN dưới dạng Worker Secrets. Đổi giá trị sau khi đã tạo tài khoản trong D1 không đổi mật khẩu đã lưu. Không đưa khóa hoặc mật khẩu vào Git.

## Kiểm tra

Lệnh `npm run deploy:cloudflare -- --dry-run` chỉ kiểm tra gói sau khi build. Khi triển khai thật, tập lệnh tìm hoặc tạo D1 cinetest-db, thay mã giữ chỗ bằng UUID thật trong bản dựng, áp dụng các migration còn thiếu rồi phát hành Worker. Dữ liệu tại máy phát triển không được đưa lên. Kiểm tra trang chủ và /api/bootstrap trên URL do Wrangler trả về. Tài khoản mẫu không hoạt động trên production.

Thiết lập APP_URL theo địa chỉ workers.dev thực tế. Email, SePay và Gemini cần cấu hình runtime riêng theo tài liệu từng dịch vụ. Dùng duy nhất một hệ thống tự triển khai để tránh chạy migration đồng thời.

# CineTest trên Cloudflare Workers

Nguồn triển khai là nhánh main của namtran511/CineTest. Worker cinetest dùng địa chỉ https://cinetest.<subdomain>.workers.dev của tài khoản Cloudflare. Bật tên miền phụ workers.dev trước lần phát hành đầu tiên.

## Kết nối bằng Workers Builds

Trong Workers & Pages, kết nối GitHub với kho CineTest, chọn nhánh main, thư mục gốc và tên Worker cinetest. Chỉ bật tự động triển khai nhánh main. Chọn Node.js 24, đặt lệnh build là `npm ci && npm run check && npm run build:cloudflare` và lệnh phát hành là `npm run deploy:cloudflare`.

Cấp quyền Workers Scripts Edit và D1 Edit trong đúng tài khoản cho token triển khai. Đặt hai biến bí mật của môi trường build là INITIAL_ADMIN_EMAIL và INITIAL_ADMIN_PASSWORD (16 đến 128 ký tự, không có khoảng trắng đầu hoặc cuối). Tập lệnh gửi hai giá trị dưới dạng Worker Secrets để khởi tạo quản trị viên. Thay biến sau khi đã khởi tạo không đổi mật khẩu trong D1. Không lưu thông tin đăng nhập trong Git.

## Kiểm tra

Lệnh `npm run deploy:cloudflare -- --dry-run` chỉ kiểm tra gói sau khi build. Khi triển khai thật, tập lệnh tìm hoặc tạo D1 cinetest-db, thay mã giữ chỗ bằng UUID thật trong bản dựng, áp dụng các migration còn thiếu rồi phát hành Worker. Dữ liệu tại máy phát triển không được đưa lên. Kiểm tra trang chủ và /api/bootstrap trên URL do Wrangler trả về. Tài khoản mẫu không hoạt động trên production.

Thiết lập APP_URL theo địa chỉ workers.dev thực tế. Email, SePay và Gemini cần cấu hình runtime riêng theo tài liệu từng dịch vụ. Dùng duy nhất một hệ thống tự triển khai để tránh chạy migration đồng thời.

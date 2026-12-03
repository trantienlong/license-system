---
stepsCompleted: [1, 2, 3, 4, 5]
documentType: product-brief
project: license-system
language: vi
date: 2026-12-03
---

# Product Brief: Hệ thống License & Web Admin (license-system)

## 1. Tóm tắt

Chủ phần mềm đang bán một phần mềm cho khách hàng. Khách trả tiền bằng **chuyển khoản ngân hàng**. Hiện chưa có cơ chế kiểm soát ai được dùng và dùng đến khi nào.

Dự án này xây ba thành phần:

1. **License API (backend):** nguồn sự thật duy nhất về tài khoản và hạn dùng.
2. **Web Admin (React + Vite):** để Admin và Nhân viên tạo tài khoản khách, **kích hoạt / gia hạn bằng tay** sau khi đã tự kiểm tra tiền về trong app ngân hàng. Có thống kê, cảnh báo hết hạn và báo cáo doanh thu.
3. **Module tích hợp trong phần mềm:** màn hình đăng nhập, cổng kiểm tra hạn (license gate) trước khi cho dùng, màn hình thông tin tài khoản, cảnh báo sắp hết hạn, màn hình "đã hết hạn" có mã QR để gia hạn.

**Không** kết nối ngân hàng. Mọi xác nhận thanh toán đều do con người bấm nút.

## 2. Vấn đề

- Không kiểm soát được hạn dùng, khách hết hạn vẫn dùng được.
- Không biết ai đang dùng, dùng bao nhiêu, đăng nhập lúc nào.
- Tài khoản có thể bị chia sẻ cho nhiều máy hoặc nhiều người.
- Nhân viên bán hàng không có công cụ chung. Không đo được doanh số và hoa hồng từng người.
- Đối soát chuyển khoản khó vì nội dung chuyển khoản lộn xộn.

## 3. Người dùng

| Vai trò | Mô tả | Nhu cầu chính |
|---|---|---|
| **Admin** (chủ phần mềm) | Toàn quyền | Quản lý tất cả khách và nhân viên, xem ai tạo khách nào, xem doanh thu toàn hệ thống, cấu hình gói, giá, ngân hàng, phiên bản app |
| **Nhân viên** (Staff) | Do Admin tạo và kích hoạt | Tạo khách, thu tiền, kích hoạt hoặc gia hạn **chỉ cho khách do mình tạo**, xem thống kê của mình |
| **Khách hàng** (Customer) | Người dùng cuối của phần mềm | Đăng nhập, biết còn bao nhiêu ngày, gia hạn dễ dàng (quét QR) |

## 4. Giải pháp và giá trị

- **Kiểm tra hạn phía server là bắt buộc.** Phần mềm chỉ chạy khi server xác nhận còn hạn (hoặc còn trong thời gian offline cho phép, được bảo vệ bằng chữ ký số).
- **Hết hạn mà chưa ai bấm "Gia hạn" thì phần mềm bị khóa.** Không có ngoại lệ tự động.
- **Mỗi đơn có mã chuyển khoản riêng và mã VietQR,** nên đối soát bằng mắt nhanh và ít nhầm.
- **Thống kê đầy đủ:** sử dụng, đăng nhập, theo tài khoản, doanh thu, số lượng bán, lịch hết hạn, doanh số và hoa hồng nhân viên.
- **Chống lách:** giới hạn số máy, một phiên đăng nhập, chống chỉnh giờ máy, phản hồi license có ký số.

## 5. Phạm vi (MVP = toàn bộ các mục chủ đầu tư đã chọn)

**Có trong phạm vi:** tất cả chức năng trong PRD (đăng nhập trong app, cổng kiểm tra hạn, thông tin tài khoản, kích hoạt theo ngày/tháng/năm, gia hạn, phân quyền Admin/Nhân viên, cảnh báo trước 2 ngày, thống kê; giới hạn máy, một phiên, đá phiên, reset máy, offline tạm, chống chỉnh giờ, ký số, khóa tài khoản, nhật ký thao tác, đổi và quên mật khẩu; gói và bảng giá, dùng thử, lịch sử giao dịch, ảnh biên lai, mã chuyển khoản riêng, VietQR, mã giảm giá, doanh số và hoa hồng nhân viên, xuất Excel, phiếu thu PDF; chuông thông báo realtime, cảnh báo trong app, màn hình hết hạn có QR, bắt buộc cập nhật, thông báo từ admin xuống app, dashboard biểu đồ, thùng rác).

**Ngoài phạm vi (đã chủ động loại):**
- Kết nối ngân hàng hoặc webhook nhận tiền tự động.
- Xác thực 2 lớp (2FA) cho admin.
- Gửi email nhắc hạn cho khách.
- Gửi thông báo qua Telegram hoặc Zalo.

## 6. Chỉ số thành công

- 100% lượt mở phần mềm đều đi qua cổng kiểm tra license.
- Khách hết hạn bị chặn trong vòng ≤ 5 phút (lần heartbeat kế tiếp) khi đang dùng, và ngay lập tức khi mở app.
- Thời gian kích hoạt hoặc gia hạn một khách trên web admin ≤ 30 giây.
- Admin xem được doanh thu tháng và danh sách sắp hết hạn trong ≤ 2 cú bấm từ dashboard.

## 7. Ràng buộc và giả định

- Frontend admin: **React + Vite**. Backend do đội phát triển chọn (đề xuất trong kiến trúc: **NestJS + PostgreSQL**).
- Giao diện tiếng Việt. Tiền tệ VND. Múi giờ hiển thị Asia/Ho_Chi_Minh.
- **Nền tảng của phần mềm khách hàng chưa xác định** (desktop, web hay mobile). License API phải độc lập nền tảng (REST + JSON). Module tích hợp viết theo hợp đồng API, kèm mã mẫu.
- Một chủ phần mềm, quy mô dự kiến vài trăm đến vài chục nghìn tài khoản khách.

## 8. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Crack phía client (sửa file thực thi) | Ký số phản hồi, kiểm tra định kỳ, làm rối mã (obfuscation) tùy nền tảng. Chấp nhận rằng không có client nào an toàn tuyệt đối |
| Mất mạng làm khách không dùng được | Thời gian offline cho phép (mặc định 24 giờ, cấu hình được) |
| Nhân viên kích hoạt khi chưa nhận tiền | Nhật ký thao tác, bắt buộc nhập số tiền và (tùy cấu hình) ảnh biên lai, báo cáo theo nhân viên |
| Server sập thì toàn bộ khách bị ảnh hưởng | Thời gian offline cho phép, sao lưu DB hằng ngày, giám sát uptime |

---
documentType: ux-design
project: license-system
language: vi
date: 2026-12-03
inputDocuments:
  - docs/planning/PRD.md
---

# UX Design: Web Admin & màn hình trong phần mềm

## 1. Nguyên tắc

1. **Thao tác tiền nhanh và khó nhầm.** Nút "Xác nhận đã thu & gia hạn" luôn hiện hạn trước → hạn sau và số tiền trong hộp xác nhận trước khi lưu.
2. **Màu theo số ngày còn lại**, dùng thống nhất ở mọi nơi:
   - Đỏ: đã hết hạn hoặc bị khóa
   - Cam: còn ≤ `warn_days` ngày (mặc định 2)
   - Vàng: còn ≤ 7 ngày
   - Xanh lá: còn > 7 ngày
   - Xanh dương: dùng thử (còn ≤ `warn_days` ngày thì tô cam và hiện hai Tag: "Sắp hết hạn" và "Dùng thử")
   - Xám: chờ thanh toán hoặc đã xóa
3. **Nhân viên không bao giờ thấy dữ liệu của người khác,** kể cả trong số đếm, biểu đồ và gợi ý tìm kiếm.
4. **Tiếng Việt tự nhiên, ngắn gọn.** Nút bắt đầu bằng động từ ("Tạo khách", "Gia hạn").
5. Thư viện UI: **Ant Design** bản ổn định mới nhất (locale `vi_VN`) để có sẵn Table, Form, DatePicker, Calendar, Upload, Notification. Biểu đồ dùng **Recharts**.

## 2. Bố cục web admin

```
┌──────────────────────────────────────────────────────────────────┐
│ [Logo] License Admin         [Tìm khách…]   🔔 3   Nguyễn A ▾     │  ← header cố định
├──────────────┬───────────────────────────────────────────────────┤
│ Dashboard    │                                                   │
│ Khách hàng   │   Breadcrumb                                      │
│ Đơn hàng     │   Tiêu đề trang                 [Nút chính]        │
│ Lịch hết hạn │   ──────────────────────────────────────────────   │
│ Thống kê   ▸ │   Bộ lọc                                           │
│  · Doanh thu │   Bảng / biểu đồ                                   │
│  · Sử dụng   │                                                   │
│  · Đăng nhập │                                                   │
│  · Tài khoản │                                                   │
│  · Hoa hồng  │                                                   │
│ Thông báo app│                                                   │
│ ── Admin ──  │                                                   │
│ Nhân viên    │                                                   │
│ Gói & giá    │                                                   │
│ Mã giảm giá  │                                                   │
│ Phiên bản app│                                                   │
│ Nhật ký      │                                                   │
│ Thùng rác    │                                                   │
│ Cấu hình     │                                                   │
└──────────────┴───────────────────────────────────────────────────┘
```

Menu nhóm "Admin" chỉ hiện với ADMIN. Nhân viên thấy "Thùng rác" (chỉ khách của mình) và "Hoa hồng" (của mình).

## 3. Màn hình web admin

### 3.1 Đăng nhập
Ô username, mật khẩu, nút "Đăng nhập", link "Quên mật khẩu?" (chỉ hiện khi đã cấu hình SMTP; nếu chưa thì hiện "Liên hệ Admin để đặt lại mật khẩu"). Lỗi: "Sai tên đăng nhập hoặc mật khẩu", "Tài khoản tạm khóa 15 phút do nhập sai nhiều lần", "Tài khoản đã bị khóa. Liên hệ Admin".

Bấm "Quên mật khẩu?": ô username, nút [Gửi link đặt lại]. Luôn hiện "Nếu tài khoản có email, link đặt lại đã được gửi. Link hết hạn sau 30 phút."

Trang **Đặt lại mật khẩu** (`/reset-password?token=…`): ô Mật khẩu mới (≥ 8 ký tự), Nhập lại, nút [Đặt lại mật khẩu]. Thành công thì về `/login` với thông báo "Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới". Link hết hạn hoặc đã dùng: "Link đặt lại mật khẩu đã hết hạn hoặc đã được dùng" kèm nút [Về trang đăng nhập].

Đăng nhập thành công mà có khách sắp hết hạn hoặc vừa hết hạn thì hiện **Modal tóm tắt**: "3 tài khoản sắp hết hạn trong {warn_days} ngày · 1 tài khoản đã hết hạn" (`warn_days` mặc định 2), nút [Xem danh sách] [Để sau].

Bị buộc đổi mật khẩu thì chuyển sang trang "Đổi mật khẩu" và chặn mọi trang khác.

### 3.2 Dashboard
- Hàng thẻ số (4 cột, xuống dòng): Tổng khách · Đang hoạt động · Dùng thử · **Sắp hết hạn** (cam, bấm sang Lịch hết hạn tab "Trong `warn_days` ngày") · **Đã hết hạn** (đỏ) · Chờ thanh toán · Đang online · Doanh thu hôm nay · Doanh thu tháng (± % so tháng trước) · Số đơn tháng.
- Lưới biểu đồ 2 cột: Doanh thu 30 ngày (cột) | Doanh thu 12 tháng (đường) · Khách mới theo tháng | Lượt đăng nhập 30 ngày · Tỉ trọng theo gói (tròn) | Top 5 nhân viên (thanh ngang, chỉ Admin).
- Hai bảng nhỏ: "Sắp hết hạn" (10 dòng, nút Gia hạn nhanh) | "Đơn chờ thanh toán" (10 dòng, nút Xác nhận).
- Admin có ô chọn "Nhân viên: Tất cả ▾" ở góc phải để lọc toàn dashboard.

### 3.3 Danh sách khách hàng
- Thanh trên: [Tìm theo mã, tên, username, SĐT] [Trạng thái ▾] [Gói ▾] [Người phụ trách ▾ (Admin)] [Hết hạn từ – đến] [Xuất Excel] [**+ Tạo khách**].
- Thẻ lọc nhanh dạng Segmented: Tất cả · Đang hoạt động · Dùng thử · Sắp hết hạn · Hết hạn · Chờ thanh toán · Bị khóa (mỗi thẻ có số đếm). Khách dùng thử sắp hết hạn được đếm ở cả thẻ Dùng thử và Sắp hết hạn, nên tổng các thẻ có thể lớn hơn Tất cả.
- Cột: Mã · Họ tên / username · Gói · Hết hạn (ngày + "còn X ngày" có màu) · Trạng thái (Tag màu) · Máy (1/2) · Đăng nhập cuối · Người tạo* · Người phụ trách* · Thao tác (Gia hạn · Xem · ⋯ [Khóa, Reset mật khẩu, Chuyển người phụ trách*, Xóa]). (*chỉ Admin)
- Chọn nhiều dòng: Admin có thao tác hàng loạt "Chuyển người phụ trách", "Xuất Excel".

### 3.4 Tạo khách (Drawer bên phải, rộng 560px)
1. Thông tin: Họ tên*, Username*, Mật khẩu* (nút sinh ngẫu nhiên + sao chép), SĐT, Email, Ghi chú, Số máy tối đa.
2. Kích hoạt (Radio dạng thẻ): **Chờ thanh toán** · **Kích hoạt ngay** · **Dùng thử {trial_days} ngày** (`trial_days` mặc định 3).
   - Chờ thanh toán / Kích hoạt ngay: chọn Gói (Select hiện giá) hoặc bật "Tự nhập thời hạn" → [Số lượng] [Ngày | Tháng | Năm] [Giá]. Ô mã giảm giá (kiểm tra ngay, hiện "Giảm 50.000 ₫"). Dòng tổng: **Phải trả: 450.000 ₫**. Hiện trước: "Hết hạn dự kiến: 03/01/2027".
   - Kích hoạt ngay: thêm Số tiền thực nhận, Phương thức, Upload ảnh biên lai.
3. Nút [Hủy] [Tạo khách]. Thành công: nếu "Chờ thanh toán" thì mở luôn Modal QR của đơn; ngược lại về trang chi tiết.

### 3.5 Chi tiết khách
- Đầu trang: Tên + mã + Tag trạng thái + "Hết hạn 03/01/2027 · còn 31 ngày". Nút: [**Gia hạn**] [Khóa] [⋯ Reset mật khẩu · Đặt hạn tùy chỉnh* · Chuyển người phụ trách* · Xóa]. Đặt hạn tùy chỉnh mở Modal: chọn ngày (không chọn giờ, cho chọn ngày đã qua), dòng "Hết hạn lúc 23:59:59 ngày {ngày}", ô Lý do bắt buộc.
- Tabs:
  - **Thông tin:** các trường, người tạo, người phụ trách, ngày tạo, ngày kích hoạt đầu tiên. Sửa được.
  - **Giao dịch:** bảng đơn (FR-51). Mỗi dòng: [QR] khi chờ, [Xác nhận đã thu], [Hủy], [Phiếu thu PDF] khi hoàn tất, [Void*].
  - **Thiết bị:** tên máy, hệ điều hành, lần đầu, lần cuối, trạng thái, nút [Gỡ máy].
  - **Phiên đăng nhập:** phiên đang hoạt động (IP, máy, bắt đầu, heartbeat cuối), nút [Đá phiên].
  - **Lịch sử đăng nhập:** bảng, lọc theo kết quả.
  - **Sử dụng:** biểu đồ cột phút sử dụng theo ngày (30 / 90 ngày), tổng giờ, số phiên.
  - **Nhật ký:** các thao tác lên khách này.

### 3.6 Gia hạn (Modal)
Chọn gói hoặc tự nhập thời hạn → mã giảm giá → chọn **"Tạo đơn chờ thanh toán"** (hiện QR) hoặc **"Đã nhận tiền, gia hạn ngay"**. Khi xác nhận luôn hiện khối tóm tắt:

```
Khách:        Nguyễn Văn B (KH000123)
Gói:          1 tháng — 500.000 ₫   Giảm: 50.000 ₫
Thực thu:     450.000 ₫
Hạn hiện tại: 10/01/2027  →  Hạn mới: 10/02/2027
```
Nút chính đổi chữ theo hành động: "Xác nhận đã thu 450.000 ₫ & gia hạn". Nút bị khóa khi đang gửi (chống bấm hai lần).

### 3.7 Modal QR đơn hàng
Ảnh VietQR (280px) · Ngân hàng · Số tài khoản [sao chép] · Chủ tài khoản · Số tiền [sao chép] · **Nội dung: LIC7K2Q9M** [sao chép] · nút [Tải ảnh QR] [Xác nhận đã thu].

### 3.8 Đơn hàng
Bảng toàn bộ đơn trong phạm vi: Mã CK · Khách · Loại · Gói / thời hạn · Thực thu · Trạng thái · Người tạo · Người xác nhận · Ngày. Lọc + Xuất Excel.

### 3.9 Lịch hết hạn
- Tabs: Hôm nay · Trong `warn_days` ngày (mặc định 2) · 7 ngày · 30 ngày · Đã hết hạn chưa gia hạn · **Lịch**.
- Chế độ Lịch: Ant `Calendar` dạng tháng. Mỗi ô có badge số khách (màu theo mức). Bấm ô thì mở danh sách bên dưới. Mỗi dòng có nút [Gia hạn].

### 3.10 Thống kê
Trang dùng chung khung: [Khoảng thời gian: Hôm nay | 7 ngày | Tháng này | Tháng trước | Năm nay | Tùy chọn] [Nhóm theo: Ngày | Tháng | Năm] [Gói ▾] [Nhân viên ▾*] [Xuất Excel]. Phía trên là thẻ tổng, giữa là biểu đồ, dưới là bảng chi tiết.
- **Doanh thu:** thẻ (Số đơn, Khách mới, Lượt gia hạn, Tổng gốc, Giảm giá, Thực thu) + biểu đồ cột chồng theo gói + bảng.
- **Sử dụng:** DAU (đường), tổng giờ (cột), top khách, phân bố phiên bản / hệ điều hành (tròn).
- **Đăng nhập:** cột chồng thành công / thất bại + bảng chi tiết.
- **Theo tài khoản:** bảng mỗi khách một dòng (FR-103), sắp xếp được mọi cột.
- **Hoa hồng:** bảng nhân viên · số đơn · thực thu · tỉ lệ · hoa hồng, có dòng tổng.

### 3.11 Chuông thông báo
Icon chuông với badge số chưa đọc. Dropdown 360px: danh sách 10 mục mới nhất (icon theo loại, nội dung, "5 phút trước"), mục chưa đọc nền nhạt. Chân dropdown: [Đọc tất cả] [Xem tất cả]. Thông báo mới đến thì hiện `notification` của Ant góc phải trên, tự đóng sau 8 giây, bấm vào thì mở chi tiết khách.

Trang **Tất cả thông báo** (`/notifications`, mở từ [Xem tất cả]): bộ lọc [Loại ▾] và Segmented Tất cả · Chưa đọc · Đã đọc, bảng (icon loại, nội dung, khách, "5 phút trước"), phân trang, nút [Đọc tất cả]. Bấm một dòng thì mở chi tiết khách và đánh dấu đã đọc. Rỗng: "Chưa có thông báo nào".

### 3.12 Các trang Admin khác
- **Nhân viên:** bảng (Tên, username, SĐT, Trạng thái [Switch Kích hoạt], Tỉ lệ HH, Số khách, Số đơn tháng, Doanh thu tháng) + Drawer tạo / sửa (có ô Email, tùy chọn, dùng để nhận link quên mật khẩu) + [Reset mật khẩu].
- **Gói & giá:** bảng kéo thả thứ tự, Switch "Đang bán", đánh dấu "Mặc định khi gia hạn".
- **Mã giảm giá:** bảng (Mã, Loại, Giá trị, Hiệu lực, Đã dùng / Tối đa, Gói áp dụng, Bật).
- **Thông báo app:** bảng + form (FR-110) với xem trước giống trong app.
- **Phiên bản app:** bảng phiên bản + 2 ô cấu hình "Phiên bản mới nhất", "Phiên bản tối thiểu".
- **Nhật ký:** bảng chỉ đọc. Mở một dòng để xem diff JSON trước / sau.
- **Thùng rác:** tabs theo loại, [Khôi phục], [Xóa vĩnh viễn*].
- **Cấu hình:** các nhóm Card: Công ty (có ô tải logo PNG / JPEG ≤ 1 MB, xem trước ảnh) · Ngân hàng (Select ngân hàng theo danh sách BIN + xem trước QR mẫu) · License · SMTP · Khóa công khai (ô chỉ đọc + nút sao chép). Card SMTP: ô mật khẩu hiện `••••` khi đã lưu mật khẩu, để nguyên là giữ mật khẩu cũ (gợi ý dưới ô: "Để nguyên •••• nếu không đổi mật khẩu. Đổi máy chủ hoặc tài khoản thì nhập lại."). Đổi máy chủ SMTP hoặc tên đăng nhập SMTP thì ô mật khẩu thành bắt buộc (không rỗng, không `••••`); để `••••` thì form báo "Nhập lại mật khẩu SMTP khi đổi máy chủ hoặc tài khoản." ở ô mật khẩu và không gửi (Story 7.2).

## 4. Màn hình trong phần mềm (module tích hợp)

Thiết kế theo nền tảng của phần mềm, nhưng giữ đúng nội dung và luồng dưới đây.

### 4.1 Luồng khởi động

```
Mở app
  └─► Có token phiên đã lưu?
        ├─ Không ─► [Đăng nhập]
        └─ Có ───► [Đang kiểm tra bản quyền…] gọi /client/license/check
                     ├─ ACTIVE / TRIAL ──────► (UPDATE_REQUIRED? → [Bắt buộc cập nhật])
                     │                         → [Thông báo admin chưa xem]
                     │                         → App chính (+ banner nếu còn ≤ `warn_days` ngày)
                     ├─ EXPIRED / PENDING / LOCKED / DELETED ─► [Đã hết hạn / Bị khóa]
                     ├─ 401 (SESSION_REVOKED / DEVICE_REVOKED / PASSWORD_RESET) ─► [Đăng nhập] + lý do
                     ├─ 403 MUST_CHANGE_PASSWORD ─► [Đổi mật khẩu] bắt buộc (4.8)
                     └─ Lỗi mạng ─► license cục bộ hợp lệ & chưa quá offline_valid_until
                                     & không phát hiện chỉnh giờ?
                                      ├─ Có ─► App chính + nhãn "Đang offline (còn Xh)"
                                      └─ Không ─► [Không kết nối được] [Thử lại]
```
Trong app chính: heartbeat mỗi 5 phút. Kết quả không hợp lệ thì đóng chức năng chính ngay và chuyển màn hình tương ứng (có lưu dữ liệu người dùng đang làm dở nếu phần mềm hỗ trợ).

### 4.2 Đăng nhập
Logo, "Đăng nhập", ô Tên đăng nhập, Mật khẩu (có nút hiện / ẩn), checkbox "Ghi nhớ đăng nhập", nút [Đăng nhập], link "Quên mật khẩu?" (hiện: "Liên hệ người bán để được đặt lại mật khẩu: 09xx… · Zalo …").

Thông điệp lỗi theo mã:
- `INVALID_CREDENTIALS`: "Sai tên đăng nhập hoặc mật khẩu."
- `RATE_LIMITED`: "Bạn nhập sai quá nhiều lần. Thử lại sau 15 phút."
- `DEVICE_LIMIT`: "Tài khoản đang dùng trên tối đa {n} máy: {danh sách}. Liên hệ người bán để gỡ bớt máy."
- `TRIAL_USED_ON_DEVICE`: "Máy này đã dùng thử trước đó. Vui lòng mua gói để tiếp tục."
- `LOCKED`: "Tài khoản đã bị khóa: {lý do}. Liên hệ người bán."
- `DELETED`: "Tài khoản không còn tồn tại."
- `SESSION_ACTIVE_ELSEWHERE`: "Tài khoản đang được dùng trên máy khác. Thoát ở máy đó rồi thử lại."
- `SESSION_REVOKED`: "Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại."
- `DEVICE_REVOKED`: "Máy này đã bị gỡ khỏi tài khoản. Đăng nhập lại hoặc liên hệ người bán."
- `PASSWORD_RESET`: "Mật khẩu đã được đặt lại. Đăng nhập bằng mật khẩu mới từ người bán."
- Lỗi mạng: "Không kết nối được máy chủ. Kiểm tra mạng và thử lại."

### 4.3 Banner sắp hết hạn
Thanh màu cam trên cùng: "⚠ Tài khoản còn **2 ngày** (hết hạn 05/12/2026). [Gia hạn ngay] [×]".

### 4.4 Thông tin tài khoản
Thẻ: Họ tên · Mã khách · Tên đăng nhập · Gói · Kích hoạt từ · **Hết hạn** (màu) · Còn lại X ngày · Thiết bị 1/2 (tên máy này) · Người hỗ trợ (tên, SĐT, Zalo). Bảng "Gia hạn gần đây" (5 dòng). Nút [Gia hạn] [Đổi mật khẩu] [Đăng xuất].

### 4.5 Đã hết hạn / Bị khóa (toàn màn hình, không có lối vào app)
- Tiêu đề: "Tài khoản đã hết hạn" (hoặc "Tài khoản đang bị khóa" kèm lý do).
- "Hết hạn lúc 23:59 ngày 03/12/2026."
- Bảng giá các gói.
- Khối thanh toán: QR (gói mặc định) · Ngân hàng · STK [Sao chép] · Chủ TK · Số tiền · Nội dung **GH KH000123** [Sao chép].
- "Sau khi chuyển khoản, người bán sẽ xác nhận và gia hạn cho bạn."
- Người hỗ trợ: tên, SĐT, Zalo.
- Nút [Tôi đã chuyển khoản, kiểm tra lại] [Đăng xuất].
- Khi Bị khóa: ẩn khối thanh toán, chỉ hiện lý do và liên hệ.
- Khi Đã xóa (`DELETED`): tiêu đề "Tài khoản không còn tồn tại", ẩn khối thanh toán như khi Bị khóa.
- Khi Chờ thanh toán (`PENDING_PAYMENT`, chưa từng kích hoạt): tiêu đề "Tài khoản chưa được kích hoạt", thay dòng "Hết hạn lúc…" bằng "Thanh toán theo thông tin dưới đây, người bán sẽ kích hoạt cho bạn."; vẫn hiện bảng giá và khối thanh toán.

### 4.6 Bắt buộc cập nhật
"Đã có phiên bản mới {latest}. Phiên bản {current} không còn được hỗ trợ." Ghi chú phát hành. Nút [Tải bản mới]. Không có nút bỏ qua.

Khi chỉ có `update.available` (không bắt buộc): gợi ý nhẹ, ví dụ dòng nhỏ dưới thanh trên cùng "Đã có phiên bản {latest}. [Tải về] [×]". Không chặn app, đóng được, hiện lại ở lần mở app kế tiếp.

### 4.7 Thông báo từ admin
Modal lần lượt từng thông báo chưa xem (Thông tin: xanh, Cảnh báo: cam). Nút [Đã hiểu].

### 4.8 Đổi mật khẩu
Mật khẩu hiện tại, mật khẩu mới (≥ 8 ký tự), nhập lại. Khi `MUST_CHANGE_PASSWORD` thì ẩn ô mật khẩu hiện tại (dùng mật khẩu tạm vừa đăng nhập) và không cho thoát màn hình.

## 5. Trạng thái rỗng, đang tải, lỗi
- Bảng rỗng: minh họa nhẹ + câu dẫn ("Chưa có khách nào. Tạo khách đầu tiên") + nút hành động.
- Đang tải: Skeleton cho thẻ và bảng, Spin cho nút.
- Lỗi API: `message.error` ngắn gọn. Lỗi 403: "Bạn không có quyền với dữ liệu này". Lỗi mạng: banner "Mất kết nối, đang thử lại…".

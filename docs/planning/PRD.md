---
stepsCompleted: [init, discovery, success, journeys, domain, scoping, functional, nonfunctional, complete]
documentType: prd
project: license-system
language: vi
date: 2026-12-03
inputDocuments:
  - docs/planning/product-brief.md
---

# PRD: Hệ thống License & Web Admin

## 1. Mục tiêu

Biến phần mềm hiện có thành sản phẩm **bán theo thời hạn**. Phần mềm chỉ chạy khi tài khoản khách **còn hạn** (do server xác nhận). Admin và Nhân viên **kích hoạt / gia hạn bằng tay** trên web admin sau khi tự kiểm tra tiền về. Hệ thống có thống kê và cảnh báo đầy đủ.

## 2. Thuật ngữ

| Thuật ngữ | Nghĩa |
|---|---|
| **Admin** | Người dùng web admin có toàn quyền |
| **Nhân viên (Staff)** | Người dùng web admin do Admin tạo. Chỉ quản lý khách do mình phụ trách |
| **Khách (Customer)** | Tài khoản đăng nhập vào phần mềm |
| **Người tạo (created_by)** | Người dùng admin đã tạo khách. Không bao giờ thay đổi |
| **Người phụ trách (owner)** | Nhân viên đang quản lý khách. Mặc định là người tạo. Chỉ Admin được chuyển |
| **Gói (Plan)** | Gói bán: tên, thời hạn (số lượng + đơn vị NGÀY/THÁNG/NĂM), giá, số máy tối đa |
| **Đơn / Giao dịch (Order)** | Một lần bán: kích hoạt mới hoặc gia hạn, có số tiền, mã chuyển khoản, trạng thái |
| **Mã chuyển khoản (transfer code)** | Chuỗi duy nhất cho mỗi đơn, khách ghi vào nội dung chuyển khoản |
| **License gate** | Bước kiểm tra trong phần mềm. Không qua thì không vào được chức năng chính |
| **Heartbeat** | Tín hiệu định kỳ từ phần mềm lên server trong lúc đang dùng |
| **Offline grace** | Khoảng thời gian phần mềm được chạy khi không kết nối được server |
| **Phiếu thu** | Chứng từ PDF cho một đơn đã thu tiền |

## 3. Vai trò và phạm vi dữ liệu

| Quyền | Admin | Nhân viên |
|---|---|---|
| Xem / sửa / khóa khách | Tất cả | Chỉ khách mình phụ trách |
| Xem cột "Người tạo", "Người phụ trách" | Có | Không (luôn là chính mình) |
| Tạo khách, tạo đơn, kích hoạt / gia hạn | Có | Có (với khách của mình) |
| Đặt ngày hết hạn tùy chỉnh | Có | Không |
| Hủy (void) giao dịch | Có | Không |
| Chuyển khách sang nhân viên khác | Có | Không |
| Quản lý nhân viên (tạo, kích hoạt, khóa, đặt tỉ lệ hoa hồng, reset mật khẩu) | Có | Không |
| Quản lý gói, mã giảm giá, cấu hình, phiên bản app | Có | Không |
| Gửi thông báo xuống app | Tất cả khách | Chỉ khách mình phụ trách |
| Thống kê | Toàn hệ thống, lọc theo nhân viên | Chỉ dữ liệu của mình |
| Nhật ký thao tác toàn hệ thống | Có | Không (chỉ thấy nhật ký trong trang chi tiết khách của mình) |
| Thùng rác: khôi phục | Có | Khách của mình |
| Thùng rác: xóa vĩnh viễn | Có | Không |

> **Quy tắc bắt buộc:** phạm vi dữ liệu phải được kiểm tra **ở backend** trong mọi truy vấn và mọi thao tác, không chỉ ẩn trên giao diện.

## 4. Hành trình chính

**H1. Bán mới (Nhân viên):** tạo khách → chọn gói (hoặc nhập thời hạn theo ngày/tháng/năm) → hệ thống tạo đơn "Chờ thanh toán" kèm mã chuyển khoản và mã VietQR → gửi QR cho khách → khách chuyển khoản → nhân viên kiểm tra app ngân hàng → bấm **"Xác nhận đã thu & kích hoạt"** (tùy cấu hình thì phải đính kèm ảnh biên lai) → khách đăng nhập phần mềm dùng được ngay.

**H2. Gia hạn:** hệ thống báo trên web khi khách còn ≤ `warn_days` ngày (mặc định 2) → nhân viên liên hệ khách → tạo đơn gia hạn → xác nhận đã thu → hạn mới = (hạn cũ nếu còn hạn, ngược lại là hôm nay) + thời hạn gói.

**H3. Khách dùng phần mềm:** mở app → đăng nhập (lần đầu) → license gate gọi server → còn hạn thì vào app (nếu còn ≤ `warn_days` ngày, mặc định 2, thì hiện banner cảnh báo) → trong lúc dùng, heartbeat mỗi 5 phút → nếu hết hạn hoặc bị khóa thì chuyển sang màn hình "Đã hết hạn" có QR gia hạn và thông tin liên hệ.

**H4. Admin giám sát:** dashboard → doanh thu, số bán, sắp hết hạn → lọc theo nhân viên → xem ai tạo khách nào → xuất Excel.

## 5. Yêu cầu chức năng

Ký hiệu nguồn: mã trong ngoặc vuông là mục chủ đầu tư đã chọn trong checklist (A = cốt lõi, B = bảo mật, C = bán hàng, D = thông báo & giao diện).

### 5.1 Xác thực web admin

- **FR-01** Đăng nhập web admin bằng username + mật khẩu. Hai vai trò: ADMIN, STAFF. [A6]
- **FR-02** Phiên làm việc dùng access token ngắn hạn (15 phút) + refresh token xoay vòng (7 ngày, cookie httpOnly). Đăng xuất thì thu hồi refresh token.
- **FR-03** Đổi mật khẩu khi đã đăng nhập (nhập mật khẩu cũ). [B10]
- **FR-04** Quên mật khẩu web admin: nếu đã cấu hình SMTP thì gửi link đặt lại (hết hạn sau 30 phút, dùng 1 lần). Nếu chưa cấu hình SMTP thì Admin reset mật khẩu cho nhân viên. Admin quên mật khẩu thì dùng lệnh CLI trên server. [B10]
- **FR-05** Khóa đăng nhập tạm thời 15 phút sau 5 lần sai liên tiếp (theo username + IP).
- **FR-06** Nhân viên bị khóa hoặc chưa kích hoạt thì không đăng nhập được. Phiên đang mở bị vô hiệu ngay. [A7]

### 5.2 Quản lý nhân viên (chỉ Admin)

- **FR-10** Admin tạo nhân viên: họ tên, username, mật khẩu tạm, số điện thoại, Zalo, email (tùy chọn, để nhận link quên mật khẩu ở FR-04), tỉ lệ hoa hồng (%), trạng thái (Kích hoạt / Khóa). [A7, C8]
- **FR-11** Admin kích hoạt, khóa, sửa, reset mật khẩu nhân viên. Nhân viên được reset phải đổi mật khẩu ở lần đăng nhập kế tiếp. [A7, B10]
- **FR-12** Danh sách nhân viên hiện số khách đang phụ trách, số đơn hoàn tất và doanh thu trong tháng này (tháng theo giờ Việt Nam; đơn và doanh thu tính cho người được tính doanh số, mục 5.10).
- **FR-13** Admin chuyển một hoặc nhiều khách từ nhân viên A sang nhân viên B. `created_by` giữ nguyên, `owner` đổi. Có ghi nhật ký.
- **FR-14** Xóa nhân viên là xóa mềm (vào thùng rác). Không xóa được nếu còn khách phụ trách, phải chuyển khách trước. [D9]

### 5.3 Quản lý khách hàng

- **FR-20** Tạo khách: mã khách (tự sinh, ví dụ `KH000123`), username đăng nhập, mật khẩu, họ tên, số điện thoại, email (tùy chọn), ghi chú, số máy tối đa (mặc định theo gói hoặc cấu hình). `created_by` = `owner` = người tạo. [A6]
- **FR-21** Khi tạo, chọn một trong ba: (a) **Chờ thanh toán**: tạo đơn kèm QR, chưa dùng được; (b) **Kích hoạt ngay**: tạo đơn đã thu và kích hoạt luôn; (c) **Dùng thử N ngày**: không tạo đơn có tiền. [A4, C2]
- **FR-22** Danh sách khách: tìm theo mã, tên, username, số điện thoại. Lọc theo trạng thái (Chờ thanh toán / Dùng thử / Đang hoạt động / Sắp hết hạn / Hết hạn / Bị khóa), gói, người phụ trách (Admin), khoảng ngày hết hạn. Cột: mã, tên, username, gói, ngày hết hạn, số ngày còn lại (tô màu), trạng thái, số máy đang dùng / tối đa, lần đăng nhập cuối, **người tạo** và **người phụ trách** (chỉ Admin). [A6, A7]
- **FR-23** Trạng thái hiển thị được **tính** từ dữ liệu, không lưu cứng:
  - Bị khóa: `locked = true`
  - Chờ thanh toán: chưa có `expires_at`
  - Hết hạn: `now > expires_at`
  - Sắp hết hạn: số ngày lịch còn lại theo giờ Việt Nam (ngày của `expires_at` trừ hôm nay) ≤ `warn_days` (mặc định 2), áp dụng cả cho khách dùng thử: khách đó mang cả hai trạng thái Sắp hết hạn và Dùng thử (hiện hai nhãn, được đếm ở cả hai thẻ và bộ lọc)
  - Dùng thử: đang trong thời gian thử
  - Đang hoạt động: các trường hợp còn lại
- **FR-24** Trang chi tiết khách gồm các tab: Thông tin · Giao dịch · Thiết bị · Phiên đăng nhập · Lịch sử đăng nhập · Sử dụng (biểu đồ) · Nhật ký thao tác. [A9, C3]
- **FR-25** Khóa / mở khóa tài khoản kèm lý do. Khi khóa, phiên không bị thu hồi: lần check hoặc heartbeat kế tiếp trả trạng thái `LOCKED` kèm lý do, phần mềm bị chặn và hiện lý do. [B7]
- **FR-26** Reset mật khẩu khách: sinh mật khẩu tạm, khách phải đổi khi đăng nhập lại. [B10]
- **FR-27** Xóa khách là xóa mềm, khách không đăng nhập được nữa. Phần mềm đang mở nhận trạng thái `DELETED` ở lần check hoặc heartbeat kế tiếp. Khôi phục được từ thùng rác. [D9]
- **FR-28** Xuất danh sách khách (theo bộ lọc hiện tại) ra Excel. [C9]

### 5.4 Gói dịch vụ và bảng giá (Admin)

- **FR-30** CRUD gói: tên, mô tả, thời hạn = số lượng + đơn vị (NGÀY / THÁNG / NĂM), giá (VND), số máy tối đa, thứ tự hiển thị, đang bán / ngừng bán, gói mặc định khi gia hạn. [C1, A4]
- **FR-31** Ngừng bán gói thì không ảnh hưởng đơn cũ. Gói đã có đơn không xóa vĩnh viễn được, chỉ xóa mềm.
- **FR-32** Bảng giá (các gói đang bán) trả về cho phần mềm để hiển thị ở màn hình gia hạn. [C1, D5]

### 5.5 Đơn hàng, thanh toán, kích hoạt và gia hạn

- **FR-40** Tạo đơn cho một khách: loại (Kích hoạt mới / Gia hạn), chọn gói **hoặc** thời hạn tự nhập (số lượng + đơn vị NGÀY / THÁNG / NĂM) kèm giá tự nhập, mã giảm giá (tùy chọn), ghi chú. [A4, A5, C1, C7]
- **FR-41** Mỗi đơn có **mã chuyển khoản duy nhất** dạng `{PREFIX}{6 ký tự}` (ví dụ `LIC7K2Q9M`). Không dùng ký tự dễ nhầm (0/O, 1/I/L). Không trùng trong toàn hệ thống. [C5]
- **FR-42** Mỗi đơn hiển thị **mã VietQR** (chuẩn NAPAS 247) với tài khoản nhận, số tiền phải trả và nội dung là mã chuyển khoản. Có nút sao chép nội dung, sao chép số tiền, tải ảnh QR. [C6]
- **FR-43** Trạng thái đơn: `PENDING` (Chờ thanh toán) → `COMPLETED` (Đã thu & đã áp dụng hạn) hoặc `CANCELLED` (Đã hủy trước khi thu). Đơn đã hoàn tất có thể bị Admin chuyển sang `VOIDED` (xem FR-48).
- **FR-44** Nút **"Xác nhận đã thu & gia hạn"** (với đơn kích hoạt mới thì là "kích hoạt"): nhập số tiền thực nhận (mặc định = số phải trả), ngày nhận, phương thức (chuyển khoản / tiền mặt), đính kèm **ảnh biên lai** (bắt buộc nếu bật `require_receipt_image`). Xác nhận xong hệ thống cập nhật `expires_at` và ghi lại `prev_expires_at` và `new_expires_at` vào đơn. Đơn có gói thì số máy tối đa của khách thành số lớn hơn giữa giá trị hiện tại và số máy của gói (không tự giảm, giữ giá trị đã sửa tay). [A4, A5, C4]
- **FR-45** Có thể **kích hoạt nhanh** ngay trong trang khách: tạo đơn và xác nhận trong một bước.
- **FR-46** Cách tính hạn mới (múi giờ Asia/Ho_Chi_Minh):
  - `base_date` = ngày của `expires_at` nếu khách còn hạn, ngược lại = **hôm nay**.
  - `end_date` = `base_date` + thời hạn (NGÀY: cộng N ngày; THÁNG: cộng N tháng theo lịch, nếu tháng đích không có ngày đó thì lấy ngày cuối tháng; NĂM: cộng N năm, 29/2 thành 28/2).
  - `expires_at` = `end_date` lúc **23:59:59** giờ Việt Nam.
  - Ví dụ: hết hạn 10/01, gia hạn 1 tháng vào 08/01 → hết hạn mới 10/02 23:59:59. Đã hết hạn từ 05/01, gia hạn 1 tháng vào 08/01 → 08/02 23:59:59.
  - Chấp nhận hệ quả: cộng tháng nối tiếp có thể làm ngày hết hạn lùi vĩnh viễn (31/01 + 1 tháng = 28/02, thêm 1 tháng = 28/03, không quay lại ngày 31).
- **FR-47** Admin được đặt **ngày hết hạn tùy chỉnh** cho khách (bắt buộc nhập lý do, có ghi nhật ký). Chỉ nhập ngày, không nhập giờ: hạn mới là ngày đó lúc 23:59:59 giờ Việt Nam. Cho phép ngày trong quá khứ (để chặn khách ngay). Không đổi ngày kích hoạt đầu tiên và trạng thái dùng thử.
- **FR-48** Admin được **hủy (void) giao dịch đã hoàn tất** nếu đó là giao dịch hoàn tất **mới nhất** của khách. Hệ thống trả `expires_at` về `prev_expires_at`. Doanh thu của đơn bị loại khỏi thống kê. Bắt buộc nhập lý do.
- **FR-49** **Hết hạn mà chưa có ai bấm xác nhận gia hạn thì khách không dùng được phần mềm.** Không có gia hạn tự động. [A5]
- **FR-50** **Mã giảm giá:** mã, loại (phần trăm / số tiền cố định), giá trị, ngày bắt đầu và kết thúc, số lượt dùng tối đa, áp dụng cho gói nào (để trống là tất cả), đang bật / tắt. Số tiền phải trả = giá − giảm, tối thiểu 0. Một lượt dùng chỉ được trừ khi đơn hoàn tất. Hiệu lực của mã (thời gian, bật / tắt, gói áp dụng) được kiểm tra lúc tạo đơn và giữ nguyên cho đơn đó; lúc xác nhận chỉ kiểm tra còn lượt. Mã giới hạn theo gói không áp cho đơn tự nhập thời hạn. [C7]
- **FR-51** **Lịch sử giao dịch** của từng khách: ngày, loại, gói / thời hạn, giá gốc, giảm giá, thực thu, mã chuyển khoản, người tạo đơn, người xác nhận, hạn trước → hạn sau, ảnh biên lai, trạng thái. [C3]
- **FR-52** **Phiếu thu PDF** cho đơn đã hoàn tất. Số phiếu `PT-YYYYMM-NNNN` (`YYYYMM` là tháng theo giờ Việt Nam của thời điểm xác nhận). Nội dung: thông tin công ty (từ cấu hình), khách, gói, thời hạn áp dụng (từ → đến), giá, giảm giá, thực thu (bằng số và bằng chữ), phương thức, người thu, ngày. Hiển thị đúng tiếng Việt có dấu. [C10]
- **FR-53** Danh sách đơn toàn hệ thống (Admin) hoặc của mình (Nhân viên): lọc theo trạng thái, ngày, gói, nhân viên. Xuất Excel. [C9]

### 5.6 Dùng thử

- **FR-55** Cấu hình `trial_days` (mặc định 3). Nhân viên tạo khách ở chế độ dùng thử thì `expires_at` = hôm nay + `trial_days` lúc 23:59:59. [C2]
- **FR-56** **Mỗi máy chỉ được dùng thử một lần:** nếu dấu vân tay thiết bị đã từng đăng nhập bằng một tài khoản dùng thử khác thì từ chối đăng nhập dùng thử trên máy đó (thông báo "Máy này đã dùng thử").
- **FR-57** Chuyển từ dùng thử sang trả phí bằng đơn kích hoạt. Hạn tính theo FR-46 (còn hạn thử thì cộng nối tiếp).

### 5.7 License API cho phần mềm

- **FR-60** **Đăng nhập trong phần mềm:** username, mật khẩu, dấu vân tay thiết bị, tên thiết bị, hệ điều hành, phiên bản app. Trả về token phiên và **license đã ký**. [A1]
- **FR-61** **License gate:** phần mềm **phải** gọi kiểm tra license khi khởi động **trước khi** mở bất kỳ chức năng chính nào. Chỉ cho dùng khi trạng thái là `ACTIVE` hoặc `TRIAL`, hoặc khi đang offline mà còn trong offline grace hợp lệ (FR-66). [A2]
- **FR-62** **Heartbeat** mỗi `heartbeat_interval` (mặc định 5 phút) trong lúc dùng. Phản hồi giống kiểm tra license. Nếu trạng thái không còn hợp lệ thì phần mềm khóa ngay và chuyển sang màn hình tương ứng. Server cộng dồn thời gian sử dụng từ heartbeat. [A2, A9]
- **FR-63** **Giới hạn số máy:** mỗi khách có `max_devices`. Đăng nhập từ máy mới khi đã đủ số máy thì từ chối với mã `DEVICE_LIMIT` và danh sách tên các máy đang dùng. [B1]
- **FR-64** **Một phiên cùng lúc:** mỗi khách chỉ có 1 phiên hoạt động. Chính sách cấu hình được: `KICK_OLD` (mặc định: đăng nhập mới đá phiên cũ, phiên cũ nhận `SESSION_REVOKED` ở heartbeat kế tiếp) hoặc `REJECT_NEW`. [B2]
- **FR-65** **Admin / Nhân viên đá phiên và reset máy:** thu hồi một phiên, hoặc gỡ một thiết bị (thiết bị bị gỡ nhận `DEVICE_REVOKED`, giải phóng một suất). [B3]
- **FR-66** **Offline grace:** mỗi phản hồi license chứa `offline_valid_until` = min(`now` + `offline_grace_hours`, `expires_at`). Mặc định 24 giờ. Khi không gọi được server (lỗi mạng, không phải lỗi từ chối), phần mềm được chạy nếu license lưu cục bộ có chữ ký hợp lệ, đúng thiết bị, chưa quá `offline_valid_until`, và không phát hiện chỉnh giờ. [B4]
- **FR-67** **Chống chỉnh giờ máy:** server luôn trả `server_time`. Phần mềm chỉ dùng giờ server để quyết định hạn khi online. Khi offline, nếu giờ máy **nhỏ hơn** lần `server_time` gần nhất đã lưu (trừ dung sai 5 phút), hoặc thời gian chạy đo bằng đồng hồ đơn điệu mâu thuẫn với giờ máy, thì **từ chối chế độ offline** và yêu cầu kết nối. [B5]
- **FR-68** **Ký số phản hồi license:** mọi phản hồi license được ký bằng **Ed25519**. Khóa bí mật chỉ nằm trên server, khóa công khai nhúng trong phần mềm. Phản hồi chứa `nonce` do client gửi lên để chống phát lại. Phần mềm từ chối phản hồi sai chữ ký hoặc sai nonce. [B6]
- **FR-69** **Thông tin tài khoản:** API trả họ tên, mã khách, username, gói hiện tại, ngày kích hoạt đầu tiên, ngày hết hạn, số ngày còn lại, trạng thái, số máy đang dùng / tối đa, tên máy hiện tại, lịch sử gia hạn gần nhất (5 đơn), thông tin liên hệ người phụ trách. [A3]
- **FR-70** **Thông tin gia hạn:** API trả bảng giá đang bán, thông tin ngân hàng, và **mã VietQR của gói mặc định** với nội dung là mã khách (ví dụ `GH KH000123`) để khách tự chuyển khoản; kèm số điện thoại / Zalo của người phụ trách. [D5, C6]
- **FR-71** **Kiểm tra phiên bản:** client gửi `app_version`. Phản hồi có `update.required` (khi phiên bản < `min_supported_version`), `update.available` (khi < `latest_version`), `download_url`, `release_notes`. Khi `required = true` thì phần mềm chặn và chỉ hiện màn hình cập nhật. [D6]
- **FR-72** **Thông báo từ admin:** phản hồi check chứa danh sách thông báo đang hiệu lực cho khách đó (id, tiêu đề, nội dung, mức độ). [D7]
- **FR-73** Đổi mật khẩu trong phần mềm. Khách có cờ `must_change_password` thì bắt buộc đổi ngay sau khi đăng nhập. [B10]
- **FR-74** Đăng xuất thì thu hồi phiên ở server và xóa license cục bộ.
- **FR-75** Mỗi lần đăng nhập (thành công / thất bại kèm lý do), mỗi lần check bị từ chối đều được ghi lại cùng IP, thiết bị, phiên bản app. [A9]
- **FR-76** Giới hạn tần suất: đăng nhập sai 5 lần / 15 phút theo username + IP thì tạm khóa 15 phút. Check và heartbeat tối đa 30 lần / phút / phiên.

**Mã trạng thái license** (dùng chung cho login / check / heartbeat): danh sách duy nhất, kèm mã HTTP, có envelope ký hay không và thông điệp tiếng Việt, nằm ở bảng `architecture.md` mục 8.5.

### 5.8 Màn hình trong phần mềm (module tích hợp)

- **FR-80** Màn hình **Đăng nhập**: username, mật khẩu, ghi nhớ đăng nhập (lưu token phiên an toàn theo nền tảng), link "Quên mật khẩu?" (hiện số điện thoại / Zalo hỗ trợ từ cấu hình), thông báo lỗi tiếng Việt theo mã trạng thái. [A1, B10]
- **FR-81** Màn hình **Đang kiểm tra bản quyền** (splash) trong lúc gọi license gate. [A2]
- **FR-82** **Banner cảnh báo sắp hết hạn** khi còn ≤ `warn_days`: "Tài khoản còn X ngày (hết hạn dd/MM/yyyy). Gia hạn ngay". Bấm vào mở màn hình gia hạn. Đóng được, nhưng hiện lại ở lần mở app kế tiếp. [D4]
- **FR-83** Màn hình **Thông tin tài khoản** theo FR-69, có nút "Gia hạn", "Đổi mật khẩu", "Đăng xuất". [A3]
- **FR-84** Màn hình **Đã hết hạn / Bị khóa**: lý do, ngày hết hạn, bảng giá, mã VietQR, thông tin chuyển khoản (ngân hàng, số tài khoản, tên, nội dung) có nút sao chép, liên hệ người phụ trách, nút **"Tôi đã chuyển khoản, kiểm tra lại"** (gọi lại check), nút "Đăng xuất". Không có lối nào vào chức năng chính. [D5, A5]
- **FR-85** Màn hình **Bắt buộc cập nhật**: phiên bản hiện tại / tối thiểu, ghi chú phát hành, nút tải về. [D6]
- **FR-86** **Hộp thông báo từ admin**: hiện các thông báo chưa xem khi vào app. Đánh dấu đã xem lưu cục bộ theo id. [D7]
- **FR-87** Các lỗi đăng nhập / thiết bị có thông báo rõ ràng. Ví dụ với `DEVICE_LIMIT`: "Tài khoản đã dùng trên tối đa N máy: [danh sách]. Liên hệ người bán để gỡ bớt máy."

### 5.9 Thông báo trên web admin

- **FR-90** Tác vụ định kỳ (mỗi giờ, và khi server khởi động) tạo thông báo:
  - `EXPIRING_SOON`: khách còn ≤ `warn_days` (mặc định **2 ngày**), kể cả khách dùng thử
  - `EXPIRED`: khách vừa hết hạn mà chưa gia hạn
  - Chống trùng: mỗi khách mỗi loại chỉ một thông báo cho mỗi giá trị `expires_at`. [A8]
- **FR-91** Người nhận: người phụ trách khách đó và **tất cả Admin**. Nhân viên không bao giờ nhận thông báo về khách của người khác. [A6, A8]
- **FR-92** **Chuông thông báo realtime** (WebSocket) trên thanh trên cùng: số chưa đọc, danh sách thả xuống, bấm vào mở chi tiết khách, "đánh dấu đã đọc", "đọc tất cả". Thông báo mới **bật lên dạng toast** ngay khi đang mở web. [D1, A8]
- **FR-93** Khi đăng nhập web admin, nếu có khách sắp hết hạn hoặc vừa hết hạn (hết hạn trong 7 ngày qua mà chưa gia hạn, cùng điều kiện với `EXPIRED` ở FR-90) trong phạm vi của mình thì **hiện hộp thoại tóm tắt**: "X tài khoản sắp hết hạn trong `warn_days` ngày (mặc định 2), Y tài khoản đã hết hạn", kèm nút xem danh sách. [A8]
- **FR-94** Các loại thông báo khác: `ORDER_COMPLETED_BY_STAFF` (gửi Admin khi nhân viên xác nhận thu tiền), `ORDER_PENDING_LONG` (đơn chờ thanh toán quá 3 ngày, gửi người phụ trách hiện tại của khách và tất cả Admin).
- **FR-95** Trang **Tất cả thông báo**: lọc theo loại, đã đọc / chưa đọc, phân trang.

### 5.10 Thống kê và báo cáo

Mọi thống kê đều theo phạm vi vai trò. Admin có thêm bộ lọc "Nhân viên". Mọi bảng đều xuất được Excel. [C9]

Số liệu tính từ đơn hoàn tất (doanh thu, số đơn, khách mới, lượt gia hạn, hoa hồng) khi gắn với một nhân viên (FR-12, top 5 và bộ lọc "Nhân viên" ở FR-100, "theo nhân viên" ở FR-104, FR-106) tính cho **người được tính doanh số** của đơn: nhân viên bấm xác nhận thu tiền thì tính cho nhân viên đó; Admin xác nhận thay thì tính cho người tạo đơn. Người được tính chốt vào đơn lúc xác nhận, không đổi khi khách được chuyển người phụ trách (FR-13). Số liệu về khách (số khách, trạng thái, lịch hết hạn, sử dụng, đăng nhập) theo người phụ trách hiện tại.

- **FR-100** **Dashboard** [D8]:
  - Thẻ số: tổng khách · đang hoạt động · dùng thử · sắp hết hạn (≤ `warn_days` ngày, mặc định 2) · đã hết hạn · chờ thanh toán · đang online (heartbeat trong 10 phút gần nhất) · doanh thu hôm nay · doanh thu tháng này (so với tháng trước) · số đơn tháng này.
  - Biểu đồ: doanh thu 30 ngày (cột) · doanh thu 12 tháng (đường) · khách mới theo tháng · lượt đăng nhập 30 ngày · tỉ trọng doanh thu theo gói (tròn) · top 5 nhân viên theo doanh thu (chỉ Admin).
  - Danh sách nhanh: 10 khách sắp hết hạn gần nhất · 10 đơn chờ thanh toán.
- **FR-101** **Thống kê sử dụng** [A9]: số khách hoạt động theo ngày (DAU), tổng giờ sử dụng theo ngày / tháng, thời lượng trung bình mỗi phiên, top khách dùng nhiều nhất, phân bố theo phiên bản app và hệ điều hành. Lọc theo khoảng ngày, gói, nhân viên.
- **FR-102** **Thống kê đăng nhập** [A9]: số lượt thành công / thất bại theo ngày, bảng chi tiết (thời gian, khách, kết quả, lý do, IP, thiết bị, phiên bản). Lọc theo khách, kết quả, khoảng ngày.
- **FR-103** **Thống kê theo tài khoản** [A9]: bảng mỗi khách một dòng gồm tổng tiền đã trả, số lần gia hạn, ngày kích hoạt đầu, ngày hết hạn, tổng giờ dùng, số lần đăng nhập, lần cuối online. Bấm vào mở chi tiết khách (tab Sử dụng có biểu đồ theo ngày).
- **FR-104** **Doanh thu và số lượng bán** [A9]: nhóm theo **ngày / tháng / năm**, theo gói, theo nhân viên. Chỉ số: số đơn hoàn tất, số khách mới, số lượt gia hạn, tổng tiền gốc, tổng giảm giá, tổng thực thu. Đơn `VOIDED` không tính.
- **FR-105** **Lịch hết hạn** [A9]: lịch tháng, mỗi ô ngày hiện số khách hết hạn ngày đó (tô màu theo mức độ). Bấm vào ngày thì hiện danh sách. Kèm các tab nhanh: Hôm nay · Trong `warn_days` ngày (mặc định 2) · 7 ngày · 30 ngày · Đã hết hạn chưa gia hạn.
- **FR-106** **Doanh số và hoa hồng nhân viên** (Admin xem tất cả, Nhân viên chỉ xem của mình) [C8]: theo khoảng thời gian, gồm số đơn, thực thu, tỉ lệ hoa hồng, tiền hoa hồng = thực thu × tỉ lệ. Người được tính doanh số theo mục 5.10: **người xác nhận thu tiền**, hoặc người tạo đơn khi Admin xác nhận thay.
- **FR-107** Bộ lọc thời gian dùng chung: Hôm nay · 7 ngày · Tháng này · Tháng trước · Năm nay · Tùy chọn.

### 5.11 Thông báo xuống phần mềm (Announcements)

- **FR-110** Tạo thông báo: tiêu đề, nội dung (văn bản thuần, có xuống dòng), mức độ (Thông tin / Cảnh báo), đối tượng (Tất cả khách / Theo gói / Khách của tôi), thời gian hiệu lực từ đến, bật / tắt. Nhân viên chỉ chọn được "Khách của tôi". [D7]
- **FR-111** Danh sách thông báo đã gửi, sửa, tắt, xóa mềm.

### 5.12 Phiên bản phần mềm (Admin)

- **FR-115** Quản lý phiên bản: số phiên bản (semver), ngày phát hành, link tải, ghi chú phát hành. Cấu hình `latest_version` và `min_supported_version`. [D6]

### 5.13 Nhật ký thao tác

- **FR-120** Ghi lại mọi thao tác thay đổi dữ liệu: ai, lúc nào, IP, hành động, đối tượng, dữ liệu trước / sau (ẩn mật khẩu và token). Các hành động: tạo / sửa / khóa / xóa / khôi phục khách, tạo / hủy / xác nhận / void đơn, đặt hạn tùy chỉnh, chuyển người phụ trách, đá phiên, gỡ thiết bị, reset mật khẩu, quản lý nhân viên, gói, mã giảm giá, cấu hình, phiên bản, thông báo. [B8]
- **FR-121** Trang Nhật ký (chỉ Admin): lọc theo người thực hiện, hành động, đối tượng, khoảng ngày. Xuất Excel.
- **FR-122** Nhật ký không sửa, không xóa được qua giao diện.

### 5.14 Thùng rác

- **FR-125** Khách, nhân viên, gói, mã giảm giá, thông báo bị xóa đều vào thùng rác (xóa mềm). Trang Thùng rác có lọc theo loại, nút Khôi phục. Chỉ Admin được xóa vĩnh viễn. Tự động xóa vĩnh viễn sau 90 ngày là **tắt** theo mặc định. [D9]
- **FR-126** Khôi phục khách thì khôi phục nguyên trạng (hạn dùng, thiết bị). Phiên cũ không được khôi phục.

### 5.15 Cấu hình hệ thống (Admin)

- **FR-130** Thông tin công ty: tên, địa chỉ, số điện thoại, Zalo, logo (dùng cho phiếu thu và màn hình hết hạn).
- **FR-131** Ngân hàng nhận tiền: ngân hàng (mã BIN NAPAS), số tài khoản, tên chủ tài khoản.
- **FR-132** Tham số license: `warn_days` (2), `trial_days` (3), `offline_grace_hours` (24), `heartbeat_interval_minutes` (5), `session_policy` (KICK_OLD), `default_max_devices` (1), `require_receipt_image` (false), `transfer_code_prefix` (LIC).
- **FR-133** SMTP (tùy chọn, chỉ dùng cho quên mật khẩu web admin).
- **FR-134** Xem khóa công khai Ed25519 hiện tại (để nhúng vào phần mềm). Không có giao diện xem khóa bí mật.

## 6. Yêu cầu phi chức năng

- **NFR-01 Bảo mật:** chỉ HTTPS. Mật khẩu băm Argon2id. Phân quyền và phạm vi dữ liệu kiểm tra ở backend. Kiểm tra dữ liệu đầu vào ở mọi endpoint. Không log mật khẩu hoặc token. Bí mật đặt trong biến môi trường. Khóa ký Ed25519 lưu ngoài mã nguồn. Bảo vệ theo OWASP Top 10 (SQL injection, XSS, CSRF cho cookie refresh, CORS chỉ cho domain admin).
- **NFR-02 Hiệu năng:** check / heartbeat p95 < 300 ms. Chịu được 50 request/giây trên VPS 2 vCPU / 4 GB. Trang danh sách < 1 giây với 50.000 khách (có phân trang và index).
- **NFR-03 Sẵn sàng:** mục tiêu 99,5%. Sao lưu PostgreSQL hằng ngày, giữ 14 bản. Có hướng dẫn khôi phục. Offline grace giúp khách không bị ảnh hưởng khi server gián đoạn ngắn.
- **NFR-04 Thời gian:** DB lưu UTC (`timestamptz`). Tính ngày nghiệp vụ và hiển thị theo Asia/Ho_Chi_Minh. Định dạng `dd/MM/yyyy HH:mm`.
- **NFR-05 Tiền:** số nguyên VND, hiển thị `1.250.000 ₫`.
- **NFR-06 Ngôn ngữ:** giao diện tiếng Việt. Mã nguồn, tên bảng, tên API bằng tiếng Anh.
- **NFR-07 Trình duyệt:** Chrome, Edge, Firefox bản mới nhất. Dùng tốt từ độ rộng 1280px, xem được trên tablet.
- **NFR-08 Kiểm thử:** unit test cho quy tắc nghiệp vụ (tính hạn, phạm vi dữ liệu, chữ ký, mã giảm giá, chống trùng thông báo). E2E test cho License API và luồng kích hoạt. Độ phủ backend phần domain ≥ 80%.
- **NFR-09 Quan sát:** log có cấu trúc (JSON), request id, endpoint `/health`. Log lỗi không lộ dữ liệu nhạy cảm.
- **NFR-10 Triển khai:** Docker Compose (api, admin, postgres). Có file `.env.example`. Migration DB tự chạy khi deploy. Có script seed tài khoản Admin đầu tiên.
- **NFR-11 Toàn vẹn dữ liệu:** xác nhận đơn và cập nhật hạn nằm trong **một transaction**, khóa dòng khách (`SELECT … FOR UPDATE`) để chống bấm hai lần hoặc hai người cùng gia hạn.

## 7. Bảng truy vết checklist → yêu cầu

| Mục đã chọn | Yêu cầu |
|---|---|
| A1 Đăng nhập trong app | FR-60, FR-80 |
| A2 Check hạn trước khi dùng | FR-61, FR-62, FR-81 |
| A3 Màn hình thông tin tài khoản | FR-69, FR-83 |
| A4 Kích hoạt tay theo ngày/tháng/năm | FR-21, FR-30, FR-40, FR-44, FR-46 |
| A5 Nút gia hạn, chưa bấm thì không dùng được | FR-44, FR-49, FR-84 |
| A6 Admin / Nhân viên, nhân viên chỉ thấy user của mình | Mục 3, FR-01, FR-22, FR-91 |
| A7 Admin tạo / kích hoạt nhân viên, xem người tạo | FR-06, FR-10–FR-14, FR-22 |
| A8 Cảnh báo trước 2 ngày trên web | FR-90–FR-93 |
| A9 Thống kê | FR-24, FR-62, FR-75, FR-100–FR-105 |
| B1 Giới hạn số máy | FR-63, FR-87 |
| B2 Một phiên cùng lúc | FR-64 |
| B3 Đá phiên, reset máy | FR-65 |
| B4 Offline tạm | FR-66 |
| B5 Chống chỉnh giờ | FR-67 |
| B6 Ký số | FR-68, FR-134 |
| B7 Khóa / tạm ngưng | FR-25 |
| B8 Nhật ký thao tác | FR-120–FR-122 |
| B10 Đổi / quên mật khẩu | FR-03, FR-04, FR-11, FR-26, FR-73, FR-80 |
| C1 Gói và bảng giá | FR-30–FR-32 |
| C2 Dùng thử | FR-21, FR-55–FR-57 |
| C3 Lịch sử giao dịch | FR-24, FR-51 |
| C4 Ảnh biên lai | FR-44 |
| C5 Mã chuyển khoản riêng | FR-41 |
| C6 VietQR | FR-42, FR-70 |
| C7 Mã giảm giá | FR-50 |
| C8 Doanh số, hoa hồng nhân viên | FR-10, FR-106 |
| C9 Xuất Excel | FR-28, FR-53, FR-121, mục 5.10 |
| C10 Phiếu thu PDF | FR-52 |
| D1 Chuông realtime | FR-92 |
| D4 Cảnh báo trong app | FR-82 |
| D5 Màn hình hết hạn có QR | FR-70, FR-84 |
| D6 Bắt buộc cập nhật | FR-71, FR-85, FR-115 |
| D7 Thông báo từ admin xuống app | FR-72, FR-86, FR-110, FR-111 |
| D8 Dashboard biểu đồ | FR-100 |
| D9 Thùng rác | FR-14, FR-27, FR-125, FR-126 |

**Đã loại theo yêu cầu:** B9 (2FA), D2 (email nhắc hạn cho khách), D3 (Telegram / Zalo).

## 8. Câu hỏi còn mở

1. **Phần mềm khách hàng chạy trên nền tảng nào, viết bằng ngôn ngữ gì?** Câu trả lời quyết định cách lấy dấu vân tay thiết bị, nơi lưu token an toàn và mã mẫu cho Epic 4. Cho đến khi có câu trả lời, Epic 4 viết theo hợp đồng API, độc lập nền tảng.
2. Có bắt buộc ảnh biên lai cho mọi đơn không? (Mặc định: không bắt buộc, cấu hình được.)
3. Hoa hồng tính cho người tạo đơn hay người xác nhận thu tiền? **Đã chốt (2026-12-05): người xác nhận thu tiền; Admin xác nhận thay thì tính cho người tạo đơn**, áp dụng cho cả doanh thu theo nhân viên (mục 5.10, FR-106).
4. Domain và nơi host (VPS nào)?

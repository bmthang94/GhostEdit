# Báo Cáo Chẩn Đoán Kỹ Thuật: Lỗi HTTP 403 Trên `socket scan create` (Socket.dev) Qua Gemini

**Ngày thực hiện:** 2026-11-18  
**Công cụ thực hiện:** Orca Browser điều khiển giao diện web Google Gemini (`https://gemini.google.com/app`)  
**Môi trường:** GhostEdit Repository (Apple Silicon macOS)  
**Phạm vi:** Phân tích độc lập blocker Socket Scan trong Phase 1 Security Baseline theo yêu cầu chủ dự án  

---

## 1. Thông Tin Phiên Làm Việc Với Gemini & Token Usage

- **Giao diện:** Google Gemini Web Client (`https://gemini.google.com/app`).
- **Mô hình khả dụng trong picker:**
  - `3.5 Flash-Lite` (Quick answers)
  - `4 Hydrogen` (Everyday help)
  - `3.1 Pro` (Detailed research)
  - `4 Argon` (Code & analysis)
- **Mô hình đã chọn thực thi:** `4 Hydrogen` (xác nhận theo yêu cầu người dùng không cần Argon; mô hình phản hồi nhanh, đầy đủ cấu trúc kỹ thuật).
- **Token Usage:** **Không có số liệu** (Giao diện web người dùng của Google Gemini không hiển thị bộ đếm token input/output cho phiên chat).
- **Tuân thủ quy chuẩn an toàn:**
  - Chỉ gửi mô tả kỹ thuật tổng quát về kiến trúc Socket CLI và lỗi HTTP 403.
  - Tuyệt đối không gửi token, API key, thông tin định danh cá nhân, nội dung manifest (`package.json`), lockfile (`package-lock.json`) hay raw log dự án.
  - Không thay đổi file cấu hình, không chạy lệnh kích hoạt scan thật lên server Socket.dev.

---

## 2. Kiến Trúc Kỹ Thuật Socket.dev (Kiểm Chứng Nguồn Chính Thức & CLI v1.15.0)

Theo tài liệu Socket.dev và phân tích kiến trúc Socket CLI:

1. **Phân tách Xác thực (Authentication) và Phân quyền (Authorization):**
   - Lệnh `socket scan list` gọi phương thức `GET /v0/orgs/{org_slug}/full-scans`. Việc lệnh này trả về HTTP 200 OK chứng minh token hợp lệ, chưa bị thu hồi và có quyền đọc danh mục scan trong tổ chức (scope `full-scans:list` hoặc tương đương).
   - Lệnh `socket scan create` gọi phương thức `POST /v0/orgs/{org_slug}/full-scans` (upload multipart form dữ liệu manifest/lockfile). Endpoint này đòi hỏi quyền ghi (`full-scans:create`), đồng thời kiểm tra tính hợp lệ của repository đích, hạn ngạch (quota/tier) của tổ chức và phạm vi ràng buộc repo của token.

2. **Thứ tự ưu tiên giải quyết ngữ cảnh (Context Resolution Precedence) của Socket CLI:**
   - Cờ lệnh dòng lệnh (`--org`, `--repo`).
   - Biến môi trường (`SOCKET_SECURITY_API_TOKEN`, `SOCKET_CLI_ORG`).
   - File cấu hình người dùng cục bộ (`~/.config/socket/config.json`).
   - Tự động suy luận từ remote Git (`origin`) hoặc trường `name` trong `package.json`.

3. **Cờ kiểm tra không ghi (Non-mutating verification) trong Socket CLI:**
   - Socket CLI v1.15.0 hỗ trợ cờ `--read-only` trên `socket scan create`: *"Similar to --dry-run except it can read from remote, stops before it would create an actual report"*.

---

## 3. Phân Tích Giả Thuyết Tiềm Ẩn (Hypotheses)

Dưới đây là các nguyên nhân khả dĩ giải thích tại sao `socket scan list` thành công nhưng `socket scan create` trả về `HTTP 403 Forbidden` kèm thông điệp `{"requiredScopes":["full-scans:create"]}` dù token được báo cáo đã thêm quyền:

| Giả thuyết | Mô tả chi tiết | Khả năng xảy ra |
|---|---|---|
| **Giả thuyết A: Token Precedence & Nguồn Cấu Hình Cũ (Stale Token Override)** | Token được cấp mới trong dashboard nhưng CLI vẫn đọc token cũ từ file cấu hình `~/.config/socket/config.json` hoặc biến môi trường `SOCKET_SECURITY_API_TOKEN`. Socket CLI không tự động đồng bộ thay đổi quyền của token cũ nếu token thực tế được cấp mới tạo ra một secret string mới. | **Rất cao** |
| **Giả thuyết B: Ràng buộc Phạm vi Repository (Repository Binding Restriction)** | Trong Socket Dashboard (Settings → API Tokens), token được thiết lập ở chế độ *"Selected repositories"* thay vì *"All repositories"*, và repository mục tiêu chưa được chọn vào danh sách cho phép. | **Cao** |
| **Giả thuyết C: Quyền hạn Role của User trong Organization (Role Ceiling)** | Token API kế thừa quyền tối đa từ vai trò (Role) của người tạo token trong Organization (Member vs Admin/Owner). Nếu tài khoản người dùng chỉ có quyền đọc (Read-only/Member) trong org, token dù được tick chọn `full-scans:create` vẫn bị chặn ở tầng phân quyền RBAC của Org. | **Trung bình** |
| **Giả thuyết D: Giới Hạn Gói Dịch Vụ / Hạn Ngạch (Plan/Tier Entitlements)** | Nếu repository là private hoặc tổ chức dùng gói miễn phí (Free tier) vượt quá quota scan private / seat limits, API có thể từ chối tạo scan mới trên private repo bằng mã 403. | **Trung bình** |
| **Giả thuyết E: Bất đồng bộ định danh Org Slug hoặc Repo Slug** | CLI tự động suy luận repo slug từ package.json hoặc git remote khác với repo đã đăng ký trên dashboard của org, dẫn đến việc API từ chối quyền truy cập (thường trả 403 để tránh rò rỉ tenant enumeration). | **Thấp** |

---

## 4. Các Bước Xác Minh Cụ Thể (Non-Mutating Verification Steps)

Các bước kiểm tra dưới đây hoàn toàn là thao tác đọc (read-only), không làm thay đổi cấu hình và không tạo scan mới:

### Bước 1: Kiểm tra nguồn token và org đang được CLI nạp
Chạy lệnh kiểm tra thông tin định danh hiển thị trên banner (hoặc kiểm tra biến môi trường):
```bash
# Kiểm tra xem có biến môi trường nào ghi đè không
env | grep -i SOCKET

# Kiểm tra org mặc định và token nguồn mà CLI đang sử dụng
socket organization list
```
*Lưu ý: Đối chiếu xem token đang dùng có đúng là `(config)` hay từ `(env)`.*

### Bước 2: Kiểm tra cờ `--read-only` trên `socket scan create`
Sử dụng cờ `--read-only` của Socket CLI v1.15.0 để chạy thử quá trình kiểm tra quyền và thu thập manifest mà **không ghi scan lên server**:
```bash
socket scan create --read-only --org bmthang --tmp --no-set-as-alerts-page package.json package-lock.json
```
*Nếu lệnh dừng lại ở 403 trước khi đọc remote, lỗi nằm ở scope token/org header. Nếu lệnh đi qua được bước authorization và dừng lại trước khi tạo báo cáo, quyền đã hợp lệ.*

### Bước 3: Kiểm tra thiết lập trên Socket Web Dashboard (Thao tác trên giao diện bởi Chủ dự án)
1. Đăng nhập `https://socket.dev/dashboard/org/bmthang/settings/api-tokens`.
2. Xác định chính xác token đang sử dụng:
   - Token có đúng là token có tiền tố hiển thị trong CLI hay không?
   - Token đang được áp dụng cho **"All repositories"** hay **"Selected repositories"**?
   - Scope `full-scans:create` đã được lưu thành công chưa?
3. Kiểm tra vai trò của tài khoản trong Organization (Settings → Members):
   - Đảm bảo tài khoản có quyền ghi (Contributor/Admin) trong organization `bmthang`.

---

## 5. Kết Luận & Khuyến Nghị Tiếp Theo Cho Phase 1

1. **Về mặt kỹ thuật:**
   - Socket CLI đã phản hồi thông điệp rõ ràng trong bằng chứng trước đó (`out/phase-1/evidence/socket-create.json`): `{"requiredScopes":["full-scans:create"]}`.
   - Nguyên nhân chính khiến lỗi vẫn xuất hiện sau khi "thêm quyền" thường là:
     1. Token mới tạo ra chưa được cập nhật vào CLI cục bộ (CLI vẫn lưu hash token cũ trong `~/.config/socket/config.json`).
     2. Token bị giới hạn repository trong cấu hình token dashboard.
2. **Khuyến nghị cho Chủ dự án:**
   - Đăng nhập lại trên máy bằng lệnh `socket login` hoặc cập nhật token mới vào file cấu hình.
   - Hoặc, theo như đã nêu trong tài liệu mở của Phase 1 (`docs/security/02-post-remediation-audit.md`), chủ dự án có thể chọn **chấp thuận báo cáo baseline scan hiện tại cùng kết quả npm audit đã sạch** để thông qua Gate Phase 1 mà không cần upload scan mới nếu chính sách bảo mật nội bộ cho phép.

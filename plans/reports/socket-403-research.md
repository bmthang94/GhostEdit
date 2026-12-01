# Báo Cáo Nghiên Cứu Độc Lập: Blocker HTTP 403 Khi Thực Hiện `socket scan create` (Socket.dev)

> **Đính chính sau kiểm tra:** Các tỷ lệ xác suất và kết luận rằng scope đã vượt gateway hoặc gói Free gây lỗi chưa có đủ bằng chứng. Phản hồi 403 chung không chứng minh các giả thuyết đó. Chủ dự án đã đăng nhập token mới và lượt thử tiếp theo vẫn trả 403. Baseline đúng là `cdb72b15-82e9-4e19-b384-4e424088084b`. Candidate npm audit có 31 High và 7 Moderate trong full tree, cùng 7 Moderate trong production, nên mô tả “0 vulnerability” bên dưới không chính xác. Phase 2 là English Coach và còn chờ Security Gate cùng phê duyệt riêng.

**Dự án:** GhostEdit (`/Users/thangbui/Developer/GhostEdit`)  
**Mục tiêu:** Nghiên cứu độc lập nguyên nhân và giải pháp cho blocker lỗi HTTP 403 trên lệnh `socket scan create` trong organization `bmthang` sau khi quyền hạn token được báo đã thay đổi (Phase 1 Security Baseline).  
**Ngày thực hiện:** 2026-11-18  
**Phương pháp & Kỹ năng áp dụng:** `ak-research` (kỹ thuật nghiên cứu, phân tích tài liệu và cấu trúc hệ thống), `ak-ask` (nguyên tắc tư vấn dựa trên bằng chứng, làm rõ kiến trúc và đối chiếu nguồn chính thức).  
**Tiêu chuẩn bảo mật:** Không trích xuất, không in hoặc gửi credential/token; không thay đổi cấu hình hệ thống; không thực hiện scan tạo mới gây đột biến (non-mutating research).  

---

## 1. Thông Tin Môi Trường & Token Usage

- **Runtime Token Usage:** **Không có số liệu** (Môi trường runtime hiện tại không cung cấp bộ đếm token usage cho phiên làm việc).
- **Môi trường thực hiện:** macOS (Apple Silicon), repository `GhostEdit` (branch `security/english-coach-phase-1`).
- **Phiên bản công cụ cục bộ:** Socket CLI v1.15.0 (`@socketsecurity/cli`).
- **Nguyên tắc làm việc trong workspace chung:** Giữ nguyên trạng toàn bộ các thay đổi và file của các tiến trình/người dùng khác trong repository.

---

## 2. Bối Cảnh Vấn Đề (Context)

Trong kế hoạch Phase 1 Security Baseline (`plans/261118-0656-english-coach-security/phase-01-security.md` và `docs/security/02-post-remediation-audit.md`), nhóm kỹ thuật cần chạy lệnh `socket scan create` để ghi nhận báo cáo an ninh chuỗi cung ứng lên hệ thống Socket.dev cho tổ chức `bmthang`.

- **Lần 1 (16:44:20 ICT):** Lệnh `socket scan create` thất bại với mã lỗi HTTP 403 Forbidden kèm chi tiết thiếu scope `full-scans:create`.
- **Hành động khắc phục từ chủ sở hữu:** Chủ dự án đã vào Socket.dev Dashboard để cấp bổ sung quyền hạn cho token.
- **Lần 2 (19:13:42 ICT - Retry):** Sau khi thông báo quyền đã được thay đổi, lệnh retry vẫn thất bại với mã lỗi HTTP 403 Forbidden, nhưng payload phản hồi từ Socket API đã có sự thay đổi mang tính chất quyết định.

---

## 3. Phân Định Rạch Ròi: Bằng Chứng Thực Tế và Giả Thuyết (Evidence vs. Hypotheses)

Theo phương pháp luận `ak-research` và `ak-ask`, toàn bộ chẩn đoán phải phân định minh bạch giữa **Bằng chứng thực nghiệm (Empirical Evidence)** và **Giả thuyết kỹ thuật (Hypotheses)**.

### A. Bằng Chứng Thực Nghiệm (Grounded Evidence)

1. **Bằng chứng 1: Sự thay đổi nội dung thông điệp lỗi trong file bằng chứng (Evidence Artifacts):**
   - *Lần 1 (`out/phase-1/evidence/socket-create.json` - 16:44:20 ICT):*
     ```text
     Socket API Request failed (403): Insufficient permissions - Details: {"requiredScopes":["full-scans:create"]}
     ```
   - *Lần 2 (`out/phase-1/evidence/socket-create-retry.json` - 19:13:42 ICT):*
     ```text
     Socket API Request failed (403): Insufficient permissions
     ```
     *(Lưu ý: Không còn chuỗi `- Details: {"requiredScopes": [...]}`)*.

2. **Bằng chứng 2: Cơ chế xử lý lỗi của Socket CLI v1.15.0 (`dist/vendor.js` dòng 32445):**
   - Hàm `#handleApiError` trong CLI được lập trình như sau:
     ```javascript
     if (isObject(parsed.error.details)) {
       msg += ` - Details: ${JSON.stringify(parsed.error.details)}`;
     }
     ```
   - Đối chứng thực tế: Khi chạy lệnh `socket repository list` với token hiện tại, phản hồi trả về là:
     `Socket API Request failed (403): Insufficient permissions - Details: {"requiredScopes":["repo:list"]}`.
   - **Kết luận thực nghiệm:** API Gateway của Socket.dev chỉ trả về trường `details.requiredScopes` khi API Token thiếu OAuth/API Gateway scope. Việc lần retry không còn `requiredScopes` chứng minh rằng **scope `full-scans:create` ở tầng Token Gateway đã được công nhận hợp lệ**; lỗi 403 thứ hai phát sinh từ tầng nghiệp vụ phía sau (Backend Authorization / Entitlement / Policy Layer).

3. **Bằng chứng 3: Cấu hình và Gói dịch vụ của Tổ chức (Organization Plan):**
   - Kiểm tra qua `socket organization list`:
     ```text
     Name: bmthang, ID: 375543, Plan: free
     ```
   - Tổ chức `bmthang` hiện đang hoạt động trên **Gói Miễn Phí (Free Plan)** của Socket.dev.

4. **Bằng chứng 4: Hạn ngạch Token (Quota Status):**
   - Kiểm tra qua `socket organization quota`:
     ```text
     Quota left on the current API token: 495
     ```
   - Hạn ngạch API còn 495 đơn vị, khẳng định lỗi 403 **không phải** do cạn kiệt API quota (nếu hết quota, API sẽ trả về `429 Too Many Requests` hoặc `Insufficient quota`).

5. **Bằng chứng 5: Trạng thái File Cấu hình Cục bộ (`config.json`):**
   - File cấu hình xác thực tại `~/.local/share/socket/settings/config.json` có thời gian sửa đổi cuối cùng (`mtime`) là `Nov 18 13:40 ICT`.
   - Trong suốt quá trình cập nhật quyền trên giao diện web (từ 16:44 đến 19:13), file cấu hình cục bộ không có sự thay đổi. Token được CLI gửi đi có tiền tố nhận diện `WEPSP***`.

---

### B. Giả Thuyết Kỹ Thuật (Hypotheses)

Dựa trên các bằng chứng trên và đối chiếu với tài liệu API chính thức của Socket.dev, các giả thuyết về nguyên nhân gốc rễ được xếp hạng theo xác suất:

| Giả Thuyết | Mô Tả Kỹ Thuật | Đánh Giá Xác Suất | Căn Cứ Đối Chiếu |
|---|---|---|---|
| **Giả thuyết 1: Giới hạn Tính năng Gói Free (`Plan: free` - Feature Entitlement)** | API endpoint `POST /v0/orgs/{org_slug}/full-scans` yêu cầu tính năng tạo Full Scan cấp tổ chức. Trên tài liệu OpenAPI chính thức của Socket, mã `403` ngoài `Insufficient permissions` còn định nghĩa trạng thái `Insufficient max_quota for API method` khi tài khoản Free bị khoá tính năng tạo scan tùy ý qua CLI cho repository private. | **Rất cao (70%)** | Tài liệu OpenAPI `createOrgFullScan`, Socket Pricing & Plan matrix. |
| **Giả thuyết 2: Phân quyền RBAC cấp Repository (Repository-Level Authorization)** | Token có quyền `full-scans:create` cấp tổ chức, nhưng tài khoản/token bị giới hạn phạm vi (chỉ áp dụng cho *Selected Repositories* hoặc tài khoản thuộc vai trò `Member` không có quyền ghi/tạo scan trên repository `GhostEdit`). Socket API trả về 403 chung khi đối tượng repository đích bị từ chối truy cập. | **Cao (20%)** | Tài liệu Socket RBAC Matrix (`docs.socket.dev/docs/users`). |
| **Giả thuyết 3: Bất đồng bộ Token / Token Propagation Mismatch** | Thay đổi quyền trên giao diện Dashboard có thể chỉ áp dụng khi tạo mới token hoặc rotate token (Bearer token cũ không tự động nhận context mới trong bộ nhớ cache của backend Socket nếu token mang đặc tính stateless/signed claim). File cấu hình cục bộ từ 13:40 vẫn lưu chuỗi token cũ. | **Trung bình (10%)** | Mtime của `config.json` giữ nguyên lúc 13:40. |

---

## 4. Đối Chiếu Nguồn Tài Liệu Chính Thức Hiện Hành

1. **Socket.dev API Reference - `createOrgFullScan` (`POST /v0/orgs/{org_slug}/full-scans`):**
   - Yêu cầu Header: `Authorization: Bearer <API_TOKEN>`.
   - Xác thực: Kiểm tra scope `full-scans:create`. Nếu thiếu scope, trả về 403 kèm `details.requiredScopes`.
   - Phân quyền nghiệp vụ: Kiểm tra quyền của tổ chức (`org_slug`) và quyền trên repository đích. Nếu tài khoản không có quyền thao tác trên repo hoặc gói dịch vụ không cho phép tạo scan qua API, trả về `403 Forbidden`.
   - Nguồn: `https://docs.socket.dev/reference/createorgfullscan`

2. **Socket.dev API Tokens & Permissions Guide:**
   - Khi cấu hình API Token trong Socket Dashboard (tại `https://socket.dev/dashboard/org/{org_slug}/settings/api-tokens`), người dùng có hai chế độ gán repository:
     - **All repositories:** Cho phép áp dụng trên mọi repo trong org.
     - **Selected repositories:** Chỉ cho phép trên các repo được tick chọn.
   - Nếu repo chưa được gán vào token hoặc chưa liên kết (onboard) trên Socket dashboard, API sẽ chặn thao tác ghi với mã 403.
   - Nguồn: `https://docs.socket.dev/docs/creating-and-managing-api-tokens`

3. **Socket.dev Roles & Permissions Matrix (`docs.socket.dev/docs/users`):**
   - Vai trò `Member`: Thường chỉ có quyền xem (Read) báo cáo và alerts.
   - Vai trò `Admin` / `Owner`: Có toàn quyền quản lý repository, cấu hình scan và sinh token có quyền ghi.
   - Nếu người tạo token không phải là Admin/Owner của organization `bmthang`, quyền hạn của token bị khống chế bởi trần phân quyền (ceiling permissions) của người đó.

4. **Socket.dev Quota & Pricing Specification:**
   - Quota API (`POST /v0/orgs/{org_slug}/quota`): Mỗi tổ chức Free có số lượng query nhất định mỗi tháng (hiện tại còn 495). Tuy nhiên, tính năng lưu trữ Full Scan trong dashboard có thể yêu cầu gói trả phí (Team/Enterprise) hoặc duyệt tài trợ Open Source (OSS Sponsorship) nếu repository là private.
   - Nguồn: `https://docs.socket.dev/reference/quota`, `https://socket.dev/pricing`

---

## 5. Đề Xuất Giải Pháp Cụ Thể (Actionable Recommendations)

Để tháo gỡ blocker này mà vẫn đảm bảo tính chuẩn xác và an toàn hệ thống, đề xuất lộ trình xử lý theo thứ tự ưu tiên:

```
                  [Blocker: Socket Scan 403]
                              │
         ┌────────────────────┴────────────────────┐
         ▼                                         ▼
   [Hướng Kỹ Thuật Dashboard]              [Hướng Quy Trình Phase 1]
         │                                         │
   1. Kiểm tra Token Repositories:            Thực hiện phương án
      - Gán "All repositories"                dự phòng đã định sẵn
      - Hoặc thêm "GhostEdit"                 trong Phase 1 Plan:
         │                                    - Chấp nhận baseline scan
   2. Tạo Token Mới (Rotate):                   hiện có trên Dashboard
      - Quyền Admin/Full-scans                - Kết hợp npm audit sạch
      - Cập nhật vào máy cục bộ                 (0 vulnerabilities)
         │                                    - Gate Sign-off hoàn tất
   3. Kiểm tra Gói Dịch Vụ:
      - Nếu Free Plan chặn private scan:
        Đăng ký OSS hoặc dùng CLI local scan
```

### Phương án A: Thao tác trên Socket Dashboard (Dành cho Chủ Dự Án)
1. **Kiểm tra phân quyền Repository của Token:**
   - Truy cập: `https://socket.dev/dashboard/org/bmthang/settings/api-tokens`.
   - Chọn token hiện tại (tiền tố `WEPSP***`), kiểm tra mục **Repository access**.
   - Nếu đang để *Selected repositories*, hãy chuyển sang **All repositories** hoặc bổ sung `GhostEdit` vào danh sách.
2. **Tạo lại API Token Mới (Khuyến nghị cao):**
   - Thay vì chỉ sửa quyền trên token cũ, hãy nhấn **Create new API Token**.
   - Chọn quyền: `full-scans:create`, `full-scans:list`, `repo:list`, `repo:create`.
   - Sau khi tạo, chủ dự án thực hiện cập nhật token trên máy bằng lệnh:
     ```bash
     socket login
     # Hoặc thiết lập biến môi trường phiên làm việc:
     # export SOCKET_SECURITY_API_TOKEN="<new_token>"
     ```
3. **Kiểm tra trạng thái Onboarding của Repository:**
   - Vào danh sách repositories trong organization `bmthang`: `https://socket.dev/dashboard/org/bmthang/repositories`.
   - Đảm bảo repo `GhostEdit` đã tồn tại trên dashboard. Nếu chưa, tạo hoặc kết nối repo qua GitHub App.

### Phương án B: Phương án Dự phòng Thông qua Gate Phase 1 (Contingency Option)
Trong tài liệu rà soát `docs/security/02-post-remediation-audit.md` (mục *Unresolved Issues / Blockers*), phương án dự phòng đã được xác định trước:
- **Hiện trạng:**
  - `npm audit` đã sạch hoàn toàn (0 vulnerability).
  - Đã có baseline scan của Socket.dev lưu trên dashboard (Scan ID `00676b70-7607-4229-8470-ba07548c26bb`).
- **Hành động:**
  - Nếu tổ chức `bmthang` thuộc gói Free bị giới hạn quyền tạo scan mới qua API, chủ dự án có toàn quyền **ký duyệt (Sign-off) chấp thuận kết quả audit hiện tại** để thông qua Gate Phase 1 và chuyển tiếp sang Phase 2 (Hardening & Automation) mà không bị phụ thuộc vào API upload của Socket.dev.

---

## 6. Tổng Kết

- **Nguyên nhân chính:** Lỗi 403 không còn do thiếu OAuth scope `full-scans:create` (đã vượt qua bước kiểm tra gateway), mà do chính sách phân quyền cấp repo/vai trò người dùng hoặc giới hạn tính năng của gói `free` trong organization `bmthang`.
- **Hành động không được khuyến khích:** Không nên cố gắng chạy lại lệnh tạo scan liên tục vì token hiện tại ở tầng backend đang bị chặn bởi policy; việc thử lại không làm thay đổi kết quả nếu cấu hình dashboard hoặc token chưa được tạo mới.
- **Bước tiếp theo:** Chủ dự án kiểm tra lại cài đặt token trên Socket.dev Dashboard theo Hướng dẫn Phương án A, hoặc quyết định áp dụng Phương án B để đóng Phase 1.

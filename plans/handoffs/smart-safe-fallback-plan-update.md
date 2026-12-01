# Continuation Contract · Handoff to `ak-plan`

**Task Focus:** Rà soát và cập nhật lộ trình kế hoạch (`plans/261118-0656-english-coach-security/`) để áp dụng giải pháp "An toàn mà vẫn mượt mà" cho GhostEdit khi tương tác với các ứng dụng nền Chromium/Electron (như Orca, Slack, Notion).

---

## 1. Mission & Goal

Tiếp nhận kết quả phân tích kiến trúc từ session trước về vấn đề **GhostEdit không thể ghi đè trực tiếp (AX in-place replacement) trên Orca composer**, và sử dụng skill **`ak-plan`** để:
1. Rà soát lại toàn bộ kế hoạch hiện tại trong thư mục `plans/261118-0656-english-coach-security/` (gồm `plan.md`, `phase-01-security.md`, `phase-02-coach.md`).
2. Cập nhật phạm vi Phase 1 và Phase 2 theo định hướng giải pháp **"An toàn mà vẫn mượt mà" (Smart & Safe Fallback)** đã được Project Owner đồng thuận.

---

## 2. Bối cảnh kỹ thuật & Nguyên nhân cốt lõi (Root Cause)

1. **Thành phần editor của Orca:** 
   - Orca sử dụng **ProseMirror** (`pmViewDesc`) trong renderer component (`NativeChatComposer-CerRjV-x.js`).
2. **Lỗi Chromium OS Bridge:**
   - Khi gọi `AXUIElementSetAttributeValue(target, kAXSelectedTextAttribute, replacementText)`, Chromium báo thành công (`kAXErrorSuccess` = 0) ở tầng native macOS.
   - Nhưng Chromium không dispatch DOM transaction/event (`beforeinput`, `input`) vào ProseMirror runtime. Do đó DOM của editor không hề thay đổi.
3. **Cơ chế an toàn của GhostEdit (Fail-Closed):**
   - Hàm native [`selection.mm:textAtRangeEquals`](file:///Users/thangbui/Developer/GhostEdit/src/native/selection.mm#L83) đọc lại trường nhập liệu ngay sau khi ghi.
   - Vì text thực tế không đổi, GhostEdit kích hoạt chốt an toàn và ném lỗi `replacement-failed`. Đây là hành vi bảo vệ tính toàn vẹn dữ liệu, **không phải bug của GhostEdit**.
4. **Rủi ro của Synthetic Paste (`Cmd+V` giả lập ngầm):**
   - Đã được phân tích và đánh giá là rủi ro cao: dễ bị focus race (dán nhầm cửa sổ khác như Terminal), làm bẩn lịch sử clipboard của người dùng (Raycast/Maccy), và vi phạm nguyên tắc *"Zero blind writes, zero synthetic keystrokes"* của Phase 1.

---

## 3. Quyết định kiến trúc: Giải pháp "An toàn mà vẫn mượt mà"

Project Owner đã thống nhất giải pháp sau:
* **Tuyệt đối không dùng phím giả lập ngầm (`Cmd+V` qua `CGEventPost`).**
* **Phân loại hành vi tương tác trên UI/UX một cách thông minh và minh bạch:**
  - **Với Native macOS Apps (TextEdit, Notes, Pages, Mail...):** Giữ nguyên nút **[ Thay thế trực tiếp ]** (In-place AX Replace) — hoạt động tự động 100%.
  - **Với Web/Electron Rich-text Editors (Orca, Slack, Notion, VS Code...):** HUD/StreamingPreview hiển thị nút **[ Copy vào Clipboard ]** (hoặc tự động chuyển sang chế độ copy kèm phím tắt nhanh). Hiển thị hướng dẫn rõ ràng: *"Đã copy bản sửa vào clipboard — nhấn Cmd+V để dán"*.
* **Tác động tới phân kỳ:**
  - **Phase 1 (Security Gate):** Chấp nhận hành vi `replacement-failed` trên Orca là một **Known Limitation** của tầng Chromium AX, phản ánh đúng cơ chế an toàn fail-closed. Không sửa code native hay làm hỏng bộ mã băm (`SHA-256`) đã được đóng gói và ký số trong `out/phase-1/`. Đóng tiêu chí QA này để chuẩn bị nghiệm thu Gate Phase 1.
  - **Phase 2 (Coach / Feature Development):** Bổ sung tính năng nhận diện target app (app profiling: phát hiện Electron/Chromium hoặc tự động fallback khi gặp `replacement-failed`) và tối ưu hoá giao diện StreamingPreview/HUD cho luồng Clipboard Copy minh bạch.

---

## 4. Trạng thái mã nguồn & Artifacts hiện tại

- **Branch hiện tại:** `security/english-coach-phase-1`
- **Head commit:** `4ddee9f` (*"docs(security): incorporate independent foreground QA"*)
- **Deliverables Phase 1 đã build:**
  - `out/phase-1/GhostEdit-1.9.0-arm64.dmg` (SHA-256: `98d3e730...`)
  - `out/phase-1/GhostEdit.app/Contents/Resources/app.asar` (SHA-256: `38a1f69a...`)
  - `out/phase-1/GhostEdit-darwin-arm64-1.9.0.zip` (SHA-256: `2da0e75a...`)
- **Tài liệu audit liên quan:**
  - [`docs/security/01-remediation-report.md`](file:///Users/thangbui/Developer/GhostEdit/docs/security/01-remediation-report.md)
  - [`docs/security/02-post-remediation-audit.md`](file:///Users/thangbui/Developer/GhostEdit/docs/security/02-post-remediation-audit.md)
- **Tập tin plan cần rà soát:**
  - [`plans/261118-0656-english-coach-security/plan.md`](file:///Users/thangbui/Developer/GhostEdit/plans/261118-0656-english-coach-security/plan.md)
  - [`plans/261118-0656-english-coach-security/phase-01-security.md`](file:///Users/thangbui/Developer/GhostEdit/plans/261118-0656-english-coach-security/phase-01-security.md)
  - [`plans/261118-0656-english-coach-security/phase-02-coach.md`](file:///Users/thangbui/Developer/GhostEdit/plans/261118-0656-english-coach-security/phase-02-coach.md)

---

## 5. Nhiệm vụ cụ thể cho Successor Agent (Instructions for `ak-plan`)

Khi thực hiện lệnh:
1. Đọc và tuân thủ chặt chẽ hướng dẫn của skill **`ak-plan`** ([`SKILL.md`](file:///Users/thangbui/Developer/GhostEdit/.agents/skills/ak-plan/SKILL.md)).
2. **Rà soát `phase-01-security.md`:**
   - Cập nhật mục kiểm thử Orca & TextEdit: xác định rõ TextEdit là benchmark đạt chuẩn in-place write; Orca được ghi nhận là verified fail-closed (chặn ghi mù thành công đối với rich-text editor).
   - Chốt trạng thái tiêu chuẩn Security Gate cho Phase 1 mà không yêu cầu viết lại `selection.mm`.
3. **Rà soát & cập nhật `phase-02-coach.md`:**
   - Bổ sung work item: Xây dựng cơ chế **Smart & Safe UX Fallback** cho web/Electron apps (tự động nhận biết target hoặc fallback sang clipboard copy minh bạch kèm toast/tooltip tiện lợi).
   - Đảm bảo giữ vững invariant: không dùng synthetic keystrokes ngầm.
4. **Cập nhật `plan.md`:** Đồng bộ tổng thể các mốc bàn giao và trạng thái giữa Phase 1 và Phase 2.

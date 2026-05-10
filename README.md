# HoTon CLI (TypeScript) — Hướng dẫn sử dụng

HoTon CLI là terminal AI coding assistant tương tác streaming, hỗ trợ đọc/viết file, chạy lệnh, memory, skills, subagents và giao diện TUI đẹp mắt.

---

## Mục lục

1. [Cài đặt & Khởi động](#1-cài-đặt--khởi-động)
2. [Cấu hình](#2-cấu-hình)
3. [Giao diện TUI — Phím tắt](#3-giao-diện-tui--phím-tắt)
4. [Slash commands](#4-slash-commands)
5. [Đính kèm file `@`](#5-đính-kèm-file-)
6. [HoTon.md — Context cho project](#6-hotonmd--context-cho-project)
7. [Memory dài hạn](#7-memory-dài-hạn)
8. [Skills — tăng cường hành vi AI](#8-skills--tăng-cường-hành-vi-ai)
9. [Subagents — ủy quyền tác vụ song song](#9-subagents--ủy-quyền-tác-vụ-song-song)
10. [Permission Modal — kiểm soát thay đổi file](#10-permission-modal--kiểm-soát-thay-đổi-file)
11. [Gợi ý follow-up & Speculation Engine ⚡](#11-gợi-ý-follow-up--speculation-engine-)
12. [Ví dụ workflow thực tế](#12-ví-dụ-workflow-thực-tế)

---

## 1. Cài đặt & Khởi động

### Yêu cầu

- **Node.js** ≥ 18 (khuyến nghị Node 20+)
- **HoTon-LMR** đang chạy (mặc định: `http://localhost:8080`)

### Build từ source

```bash
cd HoTon-CLI
npm install
npm run build
```

### Link toàn cục (tuỳ chọn)

```bash
npm link
# Sau đó dùng: hoton chat
```

### Khởi động nhanh

```bash
# Dev mode (không cần build lại)
npm run dev -- chat

# Production
node dist/index.js chat
hoton chat                              # Nếu đã npm link

# Chọn model cụ thể
hoton chat --model claude-3-5-sonnet-20241022

# Tiếp tục session cũ
hoton chat --session <session-id>
```

---

## 2. Cấu hình

File cấu hình: `~/.config/hoton/config.toml`

```toml
server_url    = "http://localhost:8080"
default_model = "claude-3-5-sonnet-20241022"
access_token  = "your-token"
```

```bash
# Cấu hình qua CLI
hoton config set server_url http://localhost:8080
hoton config set default_model aifpt/gpt-oss-120b
hoton config show
```

### Xác thực

```bash
hoton auth login       # Đăng nhập (lưu token vào config)
hoton auth logout      # Xoá token
hoton auth register    # Tạo tài khoản mới
hoton auth status      # Kiểm tra đăng nhập
```

---

## 3. Giao diện TUI — Phím tắt

### Điều hướng chung

| Phím | Chức năng |
|------|-----------|
| `Enter` | Gửi tin nhắn |
| `Ctrl+C` / `q` | Thoát |
| `Ctrl+N` | Chat mới |
| `Ctrl+S` | Ẩn/hiện sidebar danh sách session |
| `Ctrl+T` | Đổi theme màu |
| `Ctrl+M` | Bật/tắt compact mode |

### Nhập liệu

| Phím | Chức năng |
|------|-----------|
| `Enter` | Gửi |
| `Shift+Enter` / `Ctrl+J` | Xuống dòng (newline) |
| `↑` / `↓` | Di chuyển trong thanh gợi ý |
| `Esc` | Tắt thanh gợi ý |

### Thinking block

| Phím | Chức năng |
|------|-----------|
| `Ctrl+T` | Mở/đóng nội dung thinking của AI |

---

## 4. Slash commands

Gõ `/` trong ô nhập để xem danh sách lệnh:

| Lệnh | Chức năng |
|------|-----------|
| `/help` | Hiển thị danh sách phím tắt + lệnh |
| `/clear` | Xoá lịch sử chat (giữ nguyên session) |
| `/exit` | Thoát CLI |
| `/model` | Xem model đang dùng |
| `/session` | Xem thông tin session hiện tại |
| `/theme [tên]` | Đổi theme (dark / light / …) |
| `/compact` | Bật/tắt compact mode |
| `/summarize` | Tóm tắt hội thoại dài để tiết kiệm token |
| `/skill <tên>` | Kích hoạt / tắt một skill |
| `/skills` | Danh sách tất cả skills |
| `/agents` | Danh sách tất cả subagents |
| `/memory` | Xem các memory đã lưu |
| `/forget <từ khoá>` | Xoá memory khớp với từ khoá |

**Ví dụ:**

```
/model claude-3-5-sonnet-20241022
/skill review
/forget typescript
/clear
```

---

## 5. Đính kèm file `@`

Gõ `@` theo sau tên file để nhúng nội dung file vào tin nhắn:

```
Review code này: @src/main.ts
Giải thích @src/agent/index.ts
Fix bug trong @src/tools/bash.ts
So sánh @old.ts và @new.ts
```

- Nội dung file tự động nhúng vào trước khi gửi đến AI
- File > 100KB sẽ bị từ chối với cảnh báo
- Chat hiển thị `📎 Embedded: src/main.ts` để xác nhận

---

## 6. HoTon.md — Context cho project

Tạo file `HoTon.md` ở thư mục project để AI tự động hiểu context:

```markdown
# HoTon.md

## Project
Backend API Node.js + TypeScript + Prisma, deploy trên Docker.

## Code Style
- 2-space indent
- async/await, không dùng callback
- JSDoc cho mọi hàm exported

## Lệnh quan trọng
- npm run dev     → dev server
- npm run test    → chạy test
- npm run build   → build production
- npm run lint    → check lint

## Chú ý
- Tất cả business logic nằm trong src/services/
- Không dùng any trong TypeScript
```

HoTon tải file này lúc khởi động và inject vào mọi system prompt.

---

## 7. Memory dài hạn

HoTon tự động trích xuất và lưu trữ các sự kiện quan trọng từ hội thoại.

### Cách hoạt động

- Mỗi **3 lượt chat**, AI tự quét hội thoại và lưu thông tin dài hạn
- Memory lưu trong `.hoton/memory/` (theo project) hoặc `~/.hoton/memory/` (global)
- Lần chat tiếp theo, memory liên quan được tự động inject vào system prompt

### Phân loại memory

| Loại | Nội dung lưu |
|------|-------------|
| `user` | Sở thích, background, thói quen của người dùng |
| `project` | Tech stack, quyết định kiến trúc, ràng buộc |
| `feedback` | Code review feedback, lỗi phong cách đã sửa |
| `reference` | Lệnh, URL, tên file cần nhớ |

### Quản lý memory

```
/memory                  → xem toàn bộ memory đang lưu
/forget typescript       → xoá memory chứa "typescript"
/forget #project         → xoá memory tag #project
```

---

## 8. Skills — tăng cường hành vi AI

Skills inject thêm hướng dẫn vào system prompt để AI chuyên biệt hơn.

### Skills có sẵn

| Skill | Lệnh | Mô tả |
|-------|------|-------|
| `review` | `/skill review` | Code review đa chiều (security, quality, performance) |
| `batch` | `/skill batch` | Xử lý hàng loạt file song song |

### Dùng skill review

```
/skill review

# Sau đó:
Review staged changes của mình
/review src/auth.ts          → review file cụ thể
/review 42                   → review PR #42
```

### Dùng skill batch

```
/skill batch

# Sau đó:
/batch add JSDoc vào tất cả file trong src/**/*.ts
/batch refactor tên biến theo convention trong src/utils/
```

### Tạo skill tuỳ chỉnh

Tạo file `.hoton/skills/<tên>/SKILL.md` (trong project) hoặc `~/.hoton/skills/<tên>/SKILL.md` (global):

```markdown
---
name: my-skill
description: "Mô tả skill của bạn"
---

# Hướng dẫn cho skill

Khi skill này được kích hoạt:
- Luôn dùng pattern X
- Không làm Y
- Ưu tiên approach Z
```

```
/skill my-skill     → kích hoạt
/skills             → xem danh sách tất cả
```

**Ưu tiên:** project `.hoton/skills/` > global `~/.hoton/skills/` > builtin

---

## 9. Subagents — ủy quyền tác vụ song song

Subagents là các AI instance độc lập được spawn để xử lý tác vụ song song hoặc chuyên biệt.

### Agents có sẵn

| Agent | Mô tả |
|-------|-------|
| `general-purpose` | Đủ tools, phù hợp tác vụ phức tạp |
| `explore` | Read-only (view, grep, glob), phù hợp khám phá code |

AI tự động spawn subagent khi cần — bạn không cần làm gì thêm.

**Ví dụ:**
```
"Review toàn bộ src/ và liệt kê mọi potential bug"
→ AI spawn 3 agent song song: security, logic, performance
```

### Tạo agent tuỳ chỉnh

Tạo `.hoton/agents/<tên>.md` (project) hoặc `~/.hoton/agents/<tên>.md` (global):

```markdown
---
name: security-reviewer
description: "Chuyên review bảo mật"
allowedTools: [view, grep, glob, ls]
---

Bạn là security expert. Khi review code:
- Tìm SQL injection, XSS, CSRF
- Kiểm tra authentication/authorization
- Báo cáo theo mức độ: CRITICAL / HIGH / MEDIUM / LOW
```

```
/agents          → xem danh sách
```

---

## 10. Permission Modal — kiểm soát thay đổi file

Khi AI muốn tạo/sửa file hoặc chạy lệnh, một modal xuất hiện:

```
┌─ Yêu cầu quyền ─────────────────────────────────────┐
│ edit  src/utils.ts                                    │
│                                                        │
│  --- src/utils.ts                                     │
│  +++ src/utils.ts (sau khi sửa)                       │
│  @@ -10,3 +10,4 @@                                   │
│  - const timeout = 1000;                              │
│  + const timeout = 5000;  // tăng timeout             │
│                                                        │
│  [Đồng ý]   [Đồng ý (cả session)]   [Không]          │
└────────────────────────────────────────────────────────┘
```

| Tuỳ chọn | Hành vi |
|----------|---------|
| **Đồng ý** | Cho phép lần này |
| **Đồng ý (cả session)** | Tự động cho phép mọi yêu cầu tương tự trong session |
| **Không** | Từ chối; AI nhận thông báo "Permission denied" |

---

## 11. Gợi ý follow-up & Speculation Engine ⚡

### Thanh gợi ý

Sau mỗi response, HoTon tự động gợi ý 1–3 câu hỏi tiếp theo:

```
💡 Gợi ý tiếp theo:
▶ 1  Thêm TypeScript type cho hàm này
  2  Viết unit test cho code vừa tạo
  3  Cập nhật README với thay đổi mới
  ·  Khác (tự nhập…)

  ↑↓ chọn · Enter gửi · Esc đóng
```

### Speculation Engine (⚡)

Khi thanh gợi ý hiện ra, HoTon **lập tức bắt đầu pre-execute gợi ý #1** trong môi trường sandbox (copy-on-write, không ảnh hưởng file thật).

**Nếu bạn chọn gợi ý #1:**
- File thay đổi được apply **tức thì** — không cần gọi API
- Hiển thị: `⚡ Pre-computed — 2 file(s) applied instantly`

**Nếu bạn chọn gợi ý khác hoặc tự nhập:**
- Sandbox bị huỷ sạch
- Gọi API bình thường

---

## 12. Ví dụ workflow thực tế

### Review và fix code

```
> Review toàn bộ @src/auth.ts và tìm lỗ hổng bảo mật
> Fix các vấn đề bạn vừa tìm được
> Viết unit test cho hàm validateToken
```

### Tìm hiểu codebase mới

```
> Giải thích kiến trúc của project này, xem @src/index.ts
> Luồng xử lý request trong @src/server.ts như thế nào?
> Tôi muốn thêm rate limiting, bắt đầu từ đâu?
```

### Refactor hàng loạt

```
/skill batch
> Thêm error handling cho tất cả async function trong src/services/
```

### Debug

```
> Tôi gặp lỗi này: [paste error]. File liên quan: @src/db.ts
> Tại sao hàm này trả về undefined? @src/parser.ts
```

### Review code trước khi commit

```
/skill review
> Review staged changes, focus vào security và edge cases
```

---

## Quản lý Sessions

```bash
hoton sessions list              # Danh sách sessions
hoton sessions show <id>         # Xem messages của session
hoton sessions delete <id>       # Xoá session

hoton chat --session <id>        # Tiếp tục session trong TUI
```

Sessions lưu trong SQLite: `~/.local/share/hoton/sessions.db`

---

## Kết nối HoTon-LMR

```
HoTon-CLI  →  [Anthropic API format]  →  HoTon-LMR  →  upstream provider
```

```bash
# Khởi động LMR (từ project root)
./run.sh

# Hoặc Docker
docker compose -f docker/docker-compose.yml up lmr

# Kiểm tra
curl http://localhost:8080/health
```

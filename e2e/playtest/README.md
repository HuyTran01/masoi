# Bộ chơi thử tự động

Không nằm trong `npm test` hay `npx playwright test`. Server chạy ngay trong tiến trình test, phục vụ `dist/`, AI tắt.

```sh
npm run build                                  # bắt buộc, chạy lại sau mỗi lần sửa code
export PLAYTEST_OUT=~/playtest-out             # mặc định: $TMPDIR/masoi-playtest
npx tsx e2e/playtest/run.ts selftest           # bộ kiểm lộ vai phải bắt được lỗi cài sẵn
npx tsx e2e/playtest/run.ts solo [vai...]      # mặc định đủ 13 vai, 8 ghế
npx tsx e2e/playtest/run.ts online [wolves cupid traitor pup]   # 3 người (máy tính, dọc, ngang) + bot
npx tsx e2e/playtest/run.ts gm | rejoin | leave | twotab
npx tsx e2e/playtest/run.ts metrics [desktop portrait landscape] # số đo + ảnh, mức Cao và Nhẹ
npx tsx e2e/playtest/run.ts all                # tất cả, khoảng 1 giờ: chạy nền
```

| Biến | Ý nghĩa |
|---|---|
| `PLAYTEST_PORT` | cổng server (mặc định 3230) |
| `PLAYTEST_OUT` | thư mục kết quả |
| `PLAYTEST_ROOT` | thử cây mã khác (worktree khác): cần `dist/` đã build ở đó; server, luật, i18n được nạp từ cây đó |

Máy dùng chung: mọi kịch bản chỉ mở **một** trình duyệt (nhiều máy là nhiều context trong đó) nên chỉ cần 1 slot. Bọc lệnh bằng slot, viết thẳng lệnh (zsh không tách chữ trong biến):
`bash ~/.hermes/skills/software-development/masoi-lead/scripts/masoi-browser-slot.sh run q0 1 -- npx tsx e2e/playtest/run.ts online`
Không truyền cờ GL: bản vá Playwright chung đã vẽ bằng GPU. Trên máy không có bản vá, số FPS là vẽ bằng CPU.
Tiếng: mọi context nạp `quiet-audio.js`, không gì ra loa; kiểm âm thanh bằng `window.__audio` (`speech`, `peak()`, `media`).

## Kết quả

- `<OUT>/<kịch bản>/result.json`: PASS/FAIL, pha đã qua, lộ vai, lỗi console/HTTP, nút bấm bị chặn.
- `*.wire.jsonl`: mọi gói WS/HTTP từng client nhận.
- `metrics-<rộng>x<cao>-<high|low>.json`, `shots/<pha>-<rộng>x<cao>-<high|low>.png`, `bundle.json`.
- `uiCoverPct` = % ô màn hình có phần tử giao diện (bỏ lớp `pointer-events:none` không có chữ); `coverBiggest` cho biết 3 phần tử chiếm nhiều nhất, xem nó trước khi tin con số.
- `browserSlotsUsed` > 1 hoặc `load1` cao: đừng so thời gian khung hình của lần đo đó.

Ép vai (không đụng code game): Solo đặt `localStorage.werewolf_pref_role`; Online bọc `roomManager.startMatch` trong tiến trình test và truyền `customRoles` (xem `rolePlans`). Quản trò chia vai ngẫu nhiên.

## Khi đổi giao diện phải giữ hoặc sửa

- Toàn bộ `data-testid` mà `run.ts` gọi. Đáng chú ý: `dock-player-<id>` (chọn mục tiêu), các nút `role-console-*`, `voting-console-*`, `day-*`, `blindfold-*`, các lớp phủ trong `OVERLAYS`.
- Kiểm lộ vai trên DOM gắn chữ với người chơi qua `dock-player-<id>`, `data-player-id`, `live-vote-row-<id>`; bỏ qua `role-list-modal`, `role-reveal-roster`, `<select>` (danh sách vai công khai).
- Không chỗ nào còn dựa vào cấu trúc DOM, màu hay bố cục.
- Hai chỗ chưa có testid, đang dùng tên nút lấy từ i18n (vi/en). Nên thêm testid, bộ này tự dùng nếu có:
  - Nút về Trang chủ trong menu tạm dừng: `pause-home-btn` (hoặc nhãn `backToTitleBtn`).
  - Màn Quản trò: `gm-night-next-btn` (`gmNextStep`), `gm-night-resolve-btn` (`gmResolveNight`), `gm-lynch-confirm-btn` (`gmConfirmLynchBtn`), `gm-lynch-skip-btn` (`gmSkipLynchBtn`).
  - Mục tiêu của Quản trò: nút có tên bắt đầu bằng tên ghế (`🎯` đứng trước cũng được). Đổi thành thứ không phải `button` thì sửa hàm `pick`.
- Solo đọc bảng vai từ `sessionStorage.werewolf_active_match_v1`; đổi khóa này thì sửa `truthOf`.

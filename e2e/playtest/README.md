# Bộ chơi thử tự động

Không nằm trong `npm test` hay `npx playwright test`. Server chạy ngay trong tiến trình test, AI tắt.
Kịch bản chơi chạy bằng **Vite dev từ mã hiện tại** (`dist/` cũ bị bỏ qua). Riêng `metrics` đo trên **bản build** và dừng ngay nếu `dist/` cũ hơn mã nguồn. Cả hai đều tự kiểm trang chủ có/không có `/@vite/client`.

```sh
npm run build                                  # chỉ cần cho metrics (và all), sau mỗi lần sửa code
export PLAYTEST_OUT=~/playtest-out             # mặc định: $TMPDIR/masoi-playtest
npx tsx e2e/playtest/run.ts selftest           # bộ kiểm lộ vai phải bắt được lỗi cài sẵn
npx tsx e2e/playtest/run.ts solo [vai...]      # mặc định đủ 13 vai, 8 ghế
npx tsx e2e/playtest/run.ts solo-en            # giao diện tiếng Anh, chữ Việt sót ghi vào vi-on-en.json
npx tsx e2e/playtest/run.ts solo-landscape     # 844x390
npx tsx e2e/playtest/run.ts online [wolves cupid traitor pup 4 20]   # 3 người (máy tính, dọc, ngang) + bot
npx tsx e2e/playtest/run.ts gm | rejoin | leave | twotab
npx tsx e2e/playtest/run.ts metrics [desktop portrait landscape] # số đo + ảnh, mức Cao và Nhẹ
npx tsx e2e/playtest/run.ts all                # tất cả, hơn 1 giờ: chạy nền
```

| Biến | Ý nghĩa |
|---|---|
| `PLAYTEST_PORT` | cổng server (mặc định 3230) |
| `PLAYTEST_OUT` | thư mục kết quả |
| `PLAYTEST_ROOT` | thử cây mã khác (worktree khác): server, luật, i18n, giao diện đều lấy từ cây đó; `metrics` cần `dist/` mới build ở đó |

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

## So trước/sau (đo cặp)

Không có số FPS gốc đo sẵn: thời gian khung hình chỉ so được khi đo bản cũ và bản mới **liền nhau, cùng điều kiện máy**. Cả hai lệnh chạy từ cùng một cây có bộ này; `PLAYTEST_ROOT` trỏ tới mã được đo (đã `npm run build`).

```sh
# bản cũ (worktree ở 1f527ec)
PLAYTEST_PORT=3240 PLAYTEST_ROOT=<cây cũ> PLAYTEST_OUT=~/pt-cu npx tsx e2e/playtest/run.ts metrics
# bản mới, chạy ngay sau đó
PLAYTEST_PORT=3240 PLAYTEST_ROOT=<cây mới> PLAYTEST_OUT=~/pt-moi npx tsx e2e/playtest/run.ts metrics
```

Ghi kèm `load1` và `browserSlotsUsed` (đã có trong từng pha của JSON, trước khi đo khung hình) vào bảng so sánh; hai bên lệch nhiều thì đo lại cả cặp.

## Khi đổi giao diện phải giữ hoặc sửa

- Toàn bộ `data-testid` mà `run.ts` gọi. Đáng chú ý: `dock-player-<id>` (chọn mục tiêu), `role-card` (lật lá trước khi vào ván), các nút `role-console-*`, `voting-console-*`, `day-*`, `blindfold-*`, `gm-*`, các lớp phủ trong `OVERLAYS`, ô số người trong `lobby-room-rules > summary`.
- Vai trò ARIA đang dựa vào: nút xác nhận rời ván là nút đầu trong `role="alert"` của `pause-modal`; ghế bên Quản trò là `ul button[aria-pressed]`.
- Kiểm lộ vai trên DOM gắn chữ và **hình** với người chơi qua `dock-player-<id>`, `data-player-id`, `live-vote-row-<id>`, `vote-count-<id>`, `gm-victim-card-<id>`, `gm-vote-tally-row-<id>`: `data-role-emblem`, `data-badge="packmate"`, `data-role="true"` trên bảng tên, lá tranh vai (`viewBox="0 0 300 380"`). Thêm cách vẽ vai mới thì thêm vào `scanDomInPage` và vào `selftest`. Bỏ qua `role-list-modal`, `role-reveal-roster`, `<select>` (công khai).
- `selftest` mở một ván Solo thật, cấy từng chỗ lộ vào HUD và đòi bộ soi phải báo (`selftest-hud/planted.json`).
- Chữ vẽ trong canvas 3D không soi được.
- Solo đọc bảng vai từ `sessionStorage.werewolf_active_match_v1`; đổi khóa này thì sửa `truthOf`.


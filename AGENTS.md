# masoi: Ma Sói 3D (React 19 + Three.js, Express/WS, Cloudflare Worker, Netlify)

## Lệnh
- dev: `npm run dev` (tsx server.ts, cổng 3000) · build: `npm run build` · lint: `npm run lint` (tsc app + worker)
- test: `npm test` (tsx --test, danh sách file nằm trong package.json). File test mới phải được THÊM vào script `test`.
- e2e: Playwright (`e2e/`). Cloudflare: `npm run cf:dev` (cổng 3101), `npm run cf:deploy`.

## Cấu trúc
- `src/game/` luật thuần (rules, roles, smartAI, autoGM, agrouMechanics, fpvCamera), không phụ thuộc UI/server.
- `src/server/` engine online (onlineMatchEngine, realtimeCore, gmRooms, auth, apiRouter, doStateStore).
- `src/components/` UI + `village3d/`; `worker/` = Cloudflare DO; `netlify/functions/api.mts` = Netlify API.
- 3 chế độ tách biệt: Solo vs AI, Online, Quản trò thật. Sửa luật thì chạy `rules.test.ts` + `playtestSim.test.ts`.
- Không đọc/commit: `.env`, `.accounts_db.json`, `.masoi_state_db.json`, `.masoi-rooms-snapshot.json`.

## Kiểm thử bằng trình duyệt
- Luôn dùng built-in /browser (subagent `browser`, model flash). Không dùng extension browser hay Playwright ngoài, trừ khi được yêu cầu.
- Tối đa 5 browser cùng lúc, chạy theo lượt, đóng khi xong.
- Chỉ báo "đã test" khi đã chơi thật: nhiều client độc lập, đủ vai, hết ván. Nêu rõ cái gì chưa test. Quy trình: skill `masoi-qa`.

## Báo cáo trước, sửa sau
- Khi user nói "báo cáo", "chưa fix vội": chỉ báo cáo, không sửa code.
- Khi được duyệt sửa: commit trước, sửa, test lại, rồi báo. Chỉ push khi được bảo.

## Phân model
- Suy luận (kiến trúc, luật, bảo mật, debug sâu): model chính. Việc lặp lại (chơi thử, chạy test, kiểm UI): flash.

## Chống lộ vai (bất biến)
- Server là nguồn sự thật. Client chỉ nhận dữ liệu vai đó được biết: snapshot, vị trí 3D, hoạt ảnh, event, chat đều lọc theo người nhận.
- Hành động ban đêm không được tạo tín hiệu nhìn thấy trước khi tới sáng (vd sói đứng cạnh nạn nhân khi người khác bấm thức dậy).
- Quyền skip/ép bước của host phải kiểm tra phase hiện tại, chỉ áp dụng đúng lượt đó, không skip lượt người khác.
- Hồn ma xem được mọi thứ, nhưng quyền hành động (vd thợ săn bắn) dựa trên thông tin lúc còn sống.

## Luật game đã chốt
- Thợ săn: chết ban đêm thì bắn người đã ghim (đạn xuyên khiên/thuốc cứu của mục tiêu), có lựa chọn "không ghim ai". Bị cắn nhưng được bảo vệ/cứu thì không chết, không bắn. Bị vote chết thì không kéo ai theo.
- Sói: một mục tiêu thống nhất cho cả bầy. AI hỗ trợ: sói AI theo vote của người chơi. Hết giờ đêm thì tự qua lượt, kể cả lượt người thật.
- Vai đã chết vẫn được gọi ban đêm và chạy đủ thời gian, để không lộ ai đã chết (cả Online, Solo và màn Quản trò).
- Phim kết liễu chỉ phát sau khi mọi chức năng đêm đã giải quyết xong.
- Ngôn ngữ: chỉ vi + en. AI tập chơi dùng logic nội bộ (đã bỏ hẳn Gemini/`/api/ai-chat`).

## Triển khai
- Đích chính: Cloudflare Worker (DO). Vẫn hỗ trợ Netlify và Express (AI Studio). Đổi backend thì giữ API tương thích và báo user các bước thủ công.
- Express/Cloud Run: `--max-instances=1` (phòng chơi in-process + snapshot).
- Đổi/thêm domain: cập nhật Google OAuth client "masoi-web" (GCP project `ma-soi-3d`, tài khoản huy132001@gmail.com) → Authorized JavaScript origins; thêm vào `ALLOWED_ORIGINS` (WS) nếu có đặt. Client ID ở `src/config/google.ts`. Không commit client secret.

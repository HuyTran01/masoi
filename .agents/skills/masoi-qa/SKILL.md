---
name: masoi-qa
description: Quy trình QA chơi thử game Ma Sói (online, AI, quản trò) bằng built-in browser, gồm checklist lộ vai và đồng bộ. Dùng khi test, kiểm duyệt hoặc tìm bug game.
---

1. `npm run lint && npm test`.
2. Mở tối đa 5 built-in browser (subagent `browser`, model flash), mỗi cái là một người chơi độc lập. Chạy theo lượt, đóng khi xong.
3. Ma trận: mọi vai × (sống / chết đêm / chết vote) × (online / AI / quản trò) × (host skip, rớt mạng, thoát giữa ván).
4. **Lộ vai:** so payload mạng/WS từng client với vai của họ; quan sát vị trí 3D người khác ban đêm; hoạt ảnh đêm; màn quản trò; góc nhìn hồn ma.
5. Đồng bộ: di chuyển, ném đồ, chỉ tay hiện đúng trên máy khác; mic nghe được hai chiều; di chuyển mượt.
6. Kiểm UI trên production (Cloudflare/Netlify), không chỉ localhost.
7. Báo cáo: lỗi, cách tái hiện, mức độ, mục CHƯA test. Chờ duyệt rồi mới sửa.

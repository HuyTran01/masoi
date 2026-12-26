import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RealtimeRoomManager } from '../server/realtimeRooms';
import { realtimeClient } from './realtimeClient';
import { serverText, accountError, matchNote, noteKind, SERVER_TEXT_RULES } from './serverText';

const VIETNAMESE = /[À-ỹĐđ]/;
const user = (id: string) => ({ id, name: id, avatar: '🙂', elo: 1000 });

test('an English player reads why a room refused them, in English', () => {
  const mgr = new RealtimeRoomManager();
  const join = (id: string, code: string, createIfMissing = false) =>
    mgr.createOrJoinRoom(code, user(id), { createIfMissing, villageSize: 4 }) as { ok: boolean; error?: string };
  assert.equal(join('h', 'ONL-1111', true).ok, true);
  for (const id of ['a', 'b', 'c']) assert.equal(join(id, 'ONL-1111').ok, true);
  const refusals = [join('x', 'ONL-9999').error!, join('x', 'ONL-1111').error!];
  assert.deepEqual(refusals.map((r) => serverText(r, 'en')), [
    'Room ONL-9999 not found. It may be closed, or the code is wrong.',
    'Room ONL-1111 is full (4 players).',
  ]);
  assert.deepEqual(refusals.map((r) => serverText(r, 'vi')), refusals, 'Vietnamese is left alone');
});

test('every rule still matches a line the server really writes', () => {
  const files = ['realtimeRooms', 'realtimeCore', 'apiRouter', 'loginLimits', 'gameClosed', 'gmRooms', 'onlineMatchEngine'].map((f) => `src/server/${f}.ts`);
  const lines = [...files, 'worker/index.ts'].flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(['`])((?:(?!\1)[^\\\n])*)\1/g)].map((m) => m[2]));
  for (const [rule, en] of SERVER_TEXT_RULES) {
    assert.ok(lines.some((l) => rule.test(l)), `no server line for ${rule}`);
    assert.doesNotMatch(en.replace(/Doppelgänger/g, ''), VIETNAMESE);
  }
});

test('the client hands refusals, removals and closed rooms to the screen in the player’s language', () => {
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => 'en' }, configurable: true });
  const seen: string[] = [];
  const off = realtimeClient.subscribe((e) => {
    if (e.type === 'error') seen.push(e.message);
    if (e.type === 'room:kicked' || e.type === 'room:closed') seen.push(e.reason);
  });
  const emit = (e: object) => (realtimeClient as unknown as { emit: (e: object) => void }).emit(e);
  emit({ type: 'error', message: 'Phòng đã đủ chỗ.' });
  emit({ type: 'room:kicked', code: 'ONL-1', targetId: 'a', reason: 'Chủ phòng đã mời bạn ra khỏi phòng.' });
  emit({ type: 'room:closed', code: 'ONL-1', reason: 'Câu mới chưa có luật dịch.' });
  off();
  assert.deepEqual(seen, ['The room is full.', 'The host removed you from the room.', 'That did not work. Please try again.']);
});

test('the account forms tell an English player the real reason', () => {
  const say = (code: string, error = '') => accountError('en', { code, error }, 'fallback');
  assert.equal(say('USERNAME_TAKEN'), 'That username is taken. Choose another or sign in.');
  assert.equal(say('CODE_EXPIRED'), 'That temporary code has expired. Ask the game owner for a new one.');
  assert.equal(say('RATE_LIMITED'), 'Too many tries. Wait a minute.');
  assert.equal(say('INVALID_PASSWORD', 'Mật khẩu mới cần ít nhất 6 ký tự và khác mã tạm.'), 'Use 6 or more characters, not the temporary code.');
  // every refusal code of the account routes has a line of its own
  const router = readFileSync('src/server/apiRouter.ts', 'utf8');
  for (const code of ['USERNAME_TAKEN', 'INVALID_USERNAME', 'INVALID_PASSWORD', 'INVALID_DISPLAY_NAME', 'CODE_EXPIRED', 'ACCOUNT_NOT_FOUND']) {
    assert.match(router, new RegExp(`'${code}'`));
    assert.notEqual(say(code), 'fallback', code);
  }
  // a code with no line of its own still says what the server said, in English
  const google = say('INVALID_GOOGLE_TOKEN', 'Đăng nhập Google thất bại. Vui lòng thử lại.');
  assert.ok(google !== 'fallback' && !/[À-ỹĐđ]/.test(google), google);
  assert.equal(accountError('vi', { code: 'USERNAME_TAKEN', error: 'Tên này có rồi' }, 'x'), 'Tên này có rồi');
});

test('the server’s lines name no technology and do not speak of the player as somebody else', () => {
  const core = readFileSync('src/server/realtimeCore.ts', 'utf8') + readFileSync('src/server/apiRouter.ts', 'utf8');
  assert.doesNotMatch(core, /Internal message error|tải lại trang \(F5\)|Người chơi này đang hoạt động/);
  assert.equal(serverText('Bạn đang ở phòng này trên máy hoặc tab khác.', 'en'), 'You are in this room in another tab or on another device.');
  assert.equal(serverText('Máy chủ gặp lỗi, thử lại nhé.', 'en'), 'The server hit an error. Try again.');
});

test('every refusal the server writes reaches an English player as its own English line', () => {
  // Everything Vietnamese in the files that answer a player, less what is not a refusal (names, room chat, bios).
  const NOT_A_REFUSAL = /^\s*\{ name:|displayName:|bio:|senderName:|text: `|includes\('Chỉ Quản Trò'\)|'đã rời phòng'|'Chủ phòng'|'Người chơi'/;
  // Plumbing no player can act on: the general line is right for these.
  const PLUMBING = /SFU|Payload|JSON|Endpoint|SDP/;
  const files = ['realtimeRooms', 'realtimeCore', 'apiRouter', 'loginLimits', 'gameClosed', 'gmRooms', 'onlineMatchEngine'].map((f) => `src/server/${f}.ts`);
  const bad: string[] = [];
  let seen = 0;
  for (const file of [...files, 'worker/index.ts']) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line) || NOT_A_REFUSAL.test(line)) continue;
      // The match engine is full of story text: only its refusals count.
      if (file.includes('onlineMatchEngine') && !/\berror:/.test(line)) continue;
      for (const m of line.replace(/\s\/\/ .*$/, '').matchAll(/(['`])((?:(?!\1)[^\\])*)\1/g)) {
        if (!VIETNAMESE.test(m[2])) continue;
        seen += 1;
        const en = serverText(m[2], 'en');
        if (VIETNAMESE.test(en.replace(/\$\{[^}]*\}|Doppelgänger/g, '')) || (en.startsWith('That did not work') && !PLUMBING.test(m[2]))) bad.push(`${file}: ${m[2]} => ${en}`);
      }
    }
  }
  assert.ok(seen > 200, `only ${seen} lines read`);
  assert.deepEqual(bad, []);
});

test('mid-match notices: late clicks and background work stay quiet, night hides what was pressed', () => {
  const note = (message: string, night = false, extra: { code?: string; chatId?: string; note?: 'quiet' | 'asis' } = {}, lang: 'vi' | 'en' = 'vi') =>
    matchNote({ message: serverText(message, lang), note: extra.note ?? noteKind(message), ...extra }, night, lang);

  // Late / already-done clicks and background work: silent day and night.
  for (const msg of [
    'Chỉ có thể xác nhận sẵn sàng bỏ phiếu trong pha Thảo Luận ban ngày.',
    'Hiện chưa đến pha Bỏ Phiếu ban ngày.',
    'Phiếu đã khóa.',
    'Phòng chưa vào ván đấu.',
    'Hiện không phải pha Ban Đêm.',
    'Không có lượt đêm nào đang hoạt động.',
    'Hiện chưa đến lượt vai trò của bạn.',
    'Không phải lượt Ma Sói.',
    'Bạn đã xác nhận lượt đêm này rồi.',
    'Bạn đã soi 1 người trong đêm nay rồi.',
    'Cupid chỉ ghép đôi vào Đêm 1.',
    'Nhân Bản chỉ chọn hình mẫu vào Đêm 1.',
    'Chỉ có thể ném đạo cụ vào Ban Ngày (Thảo Luận / Bỏ Phiếu).',
    'Ban đêm không thể dùng biểu cảm 3D.',
    'Đạo cụ này đã được ném rồi.',
    'Biểu cảm này đã được gửi rồi.',
    'Ban đêm không đồng bộ chuyển động của người còn sống.',
    'Người đang ngồi yên không cần đồng bộ.',
    'Bạn chưa tham gia phòng này.',
    'Chỉ người chơi còn sống mới có thể bỏ phiếu.',
    'Chỉ người chơi còn sống mới có thể xác nhận sẵn sàng bỏ phiếu.',
    'Bạn đã tử trận và không thể hành động ban đêm.',
    'Bạn đã thành Hồn Ma — không thể ném đạo cụ tương tác với người sống!',
    'Hồn Ma không thể dùng biểu cảm 3D.',
    'Chỉ có thể ném đạo cụ vào người chơi khác còn sống.',
    'Invalid JSON message',
  ]) {
    assert.equal(note(msg, false), '', `day should be silent: ${msg}`);
    assert.equal(note(msg, true), '', `night should be silent: ${msg}`);
  }
  assert.equal(note('Lỗi kết nối máy chủ phòng chơi.', true, { note: 'quiet' }), '');
  assert.equal(note('Phòng hoặc máy chủ đã đầy, thử lại sau ít phút.', false, { code: 'SERVER_FULL' }), '');
  assert.equal(note('Máy chủ miễn phí đã hết lượt hôm nay.', true, { code: 'QUOTA_EXCEEDED' }), '');

  // Role-free notices say what happened even at night, except when tied to a chat line.
  for (const msg of [
    'Máy chủ đang bận, thử lại sau ít phút.',
    'Thao tác quá nhanh. Vui lòng chờ giây lát.',
    'Máy chủ vừa cập nhật — vui lòng tải lại trang để vào phòng.',
    'Bạn đang ở phòng này trên máy hoặc tab khác.',
    'Phiên đăng nhập không hợp lệ.',
    'Cần đăng nhập lại.',
  ]) {
    assert.equal(note(msg, true), `⚠️ ${msg}`);
  }
  assert.equal(note('Thao tác quá nhanh. Vui lòng chờ giây lát.', true, { chatId: 'm1' }), '⚠️ Chưa gửi được, thử lại sau giây lát.');

  // A ghost's chat line in the main room is a real refusal, unlike a ghost's late throw.
  assert.notEqual(note('Bạn đã thành Hồn Ma — không thể gửi tin nhắn vào phòng chính!', false, { chatId: 'm3' }), '');

  // Real refusals: shown by day, generic at night (never name the pressed action).
  assert.equal(note('Mục tiêu bỏ phiếu không hợp lệ.', false), '⚠️ Mục tiêu bỏ phiếu không hợp lệ.');
  assert.equal(note('Không thể bảo vệ cùng một người 2 đêm liên tiếp!', true), '⚠️ Chưa gửi được, thử lại sau giây lát.');
  assert.equal(note('Bạn đã dùng Bình Độc hoặc quyền năng đã bị phong ấn.', true, {}, 'en'), '⚠️ Not sent, try again in a moment.');
  assert.equal(note('Bạn gửi tin nhắn quá nhanh. Vui lòng chờ vài giây.', true, { chatId: 'm2' }), '⚠️ Chưa gửi được, thử lại sau giây lát.');

  const app = readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /const note = evt\.type === 'error' \? matchNote\(evt, phaseRef\.current === 'night', lang\) : '';/);
});

test('App: a line beside the buttons does not outlive its phase, and playing solo from the keyboard gives the chair back', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  // cleared on leaving the night, and only then: a mic line said as the vote opens stays its 6.5 seconds
  assert.match(app, /if \(notePhaseRef\.current === 'night'\) setMicNote\(''\);\s*notePhaseRef\.current = phase;/);
  const keyStart = app.slice(app.indexOf('Never start over an unfinished match from the keyboard'), app.indexOf("window.addEventListener('keydown', onKeyDown)"));
  assert.match(keyStart, /giveUpLobbySeat\(\);\s*handleStartMatch\(/);
  const deps = app.slice(app.indexOf("window.addEventListener('keydown', onKeyDown)"), app.indexOf('// Subscribe to server-authoritative Online 3D match state'));
  assert.match(deps, /lobbyRoomCode,\s*roomSuperseded,/, 'the key handler would see a chair from an old render');
  assert.match(app, /if \(lobbyRoomCode\) setRoomStatusNotice\(\{ tone: 'host', text: MENU_TEXT\[lang\]\.leftRoom\(code\) \}\);/);
});

test('App and card: another account is not taken over, and an answer about a given-up chair is dropped', () => {
  const app = readFileSync('src/App.tsx', 'utf8');
  assert.match(app, /if \(stored && stored !== token && tokenUserId\(stored\) === tokenUserId\(token\)\)/);
  const card = readFileSync('src/components/VirtualCardPlayerView.tsx', 'utf8');
  const save = card.slice(card.indexOf('/self-role`'), card.indexOf('const handleLeaveRoom'));
  assert.match(save, /if \(shownRef\.current\?\.code !== playerView\.code\) return;/);
});

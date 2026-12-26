import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RealtimeRoomManager } from '../server/realtimeRooms';
import { realtimeClient } from './realtimeClient';
import { serverText, accountError, SERVER_TEXT_RULES } from './serverText';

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

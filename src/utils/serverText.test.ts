import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RealtimeRoomManager } from '../server/realtimeRooms';
import { realtimeClient } from './realtimeClient';
import { serverText, SERVER_TEXT_RULES } from './serverText';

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
  const files = ['realtimeRooms', 'realtimeCore', 'apiRouter', 'loginLimits', 'gameClosed'].map((f) => `src/server/${f}.ts`);
  const lines = [...files, 'worker/index.ts'].flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(['`])((?:(?!\1)[^\\\n])*)\1/g)].map((m) => m[2]));
  for (const [rule, en] of SERVER_TEXT_RULES) {
    assert.ok(lines.some((l) => rule.test(l)), `no server line for ${rule}`);
    assert.doesNotMatch(en, VIETNAMESE);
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

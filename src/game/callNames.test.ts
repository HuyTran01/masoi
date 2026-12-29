import test from 'node:test';
import assert from 'node:assert/strict';
import { callNames, nameKey, type VoiceBank } from './callNames';
import { VOICE_BANK } from './voiceBank';

const seats = (table: string[], bank: VoiceBank = VOICE_BANK) => callNames(table, bank);
const one = (name: string) => seats([name])[0];
const SEAT1 = 'người ngồi ghế số 1';

test('one name however it is written: case, NFC or NFD, old or new tone marks, emoji, "_" and a trailing number', () => {
  assert.equal(nameKey('THUỲ'), nameKey('Thùy'));
  assert.equal(nameKey('Huy'.normalize('NFD') + ' 🐔'), 'huy');
  assert.equal(nameKey('Đức Anh'.normalize('NFD')), nameKey('đức anh'));
  assert.equal(nameKey('Sói_Già'), 'sói già');
  assert.equal(nameKey('Huy99'), 'huy');
  assert.equal(nameKey('Gà Con 🐔'), 'gà con');
  assert.equal(nameKey('Minh Khôi (Bot)'), 'minh khôi');
  assert.equal(one('Thuỳ'), one('THÙY'));
  assert.equal(one('Huy99'), 'Huy');
  assert.equal(one('huy 🦊'), 'Huy');
});

test('a recorded name is read whole', () => {
  assert.equal(one('cu tèo'), 'Cu Tèo');
  assert.equal(one('Ông Ba Bị'), 'Ông Ba Bị');
  assert.equal(one('Minh Khôi'), 'Minh Khôi');
});

test('a full name is called by its last two words, else its last, only when every word is a name word', () => {
  assert.equal(one('Nguyễn Văn Huy'), 'Huy');
  assert.equal(one('Trần Thị Lan'), 'Lan');
  assert.equal(one('Nguyễn Hoàng Minh Khôi'), 'Minh Khôi');
  assert.equal(one('Phạm Quốc Huy'), 'Quốc Huy');
  for (const stranger of ['Ba của Huy', 'Vợ Minh', 'Chồng Lan', 'boy pho 2k5', 'No1 Sài Gòn', 'HuyTran01', 'xXKillerXx', 'Người Chơi #929', 'Sói_Già', '🐔', ''])
    assert.equal(one(stranger), SEAT1, stranger);
});

test('a "Thùy …" the voice could not record is called by the given name', () => {
  const bank: VoiceBank = { names: ['Trang', 'Linh', 'Dung', 'Dương'], syllables: 'thùy trang linh dung dương', toneless: {} };
  for (const given of ['Trang', 'Linh', 'Dung', 'Dương']) assert.equal(seats([`Thùy ${given}`], bank)[0], given);
  // with the real bank: whole when it was recorded, else the given name, never a seat number
  for (const given of ['Trang', 'Linh', 'Dung', 'Dương']) assert.ok([`Thùy ${given}`, given].includes(one(`Thùy ${given}`)), given);
});

test('typed without tone marks: guessed only when one spelling holds 80% of the data', () => {
  assert.equal(one('Tuan Kiet'), 'Tuấn Kiệt');
  assert.equal(one('tuan'), 'Tuấn');
  assert.equal(one('Nguyen Van Huy'), 'Huy');
  assert.equal(one('Hung'), SEAT1); // Hùng or Hưng
  assert.equal(one('Nguyen Van Hung'), SEAT1);
});

test('two seats never sound alike: the longer form when the two differ, else both by seat', () => {
  assert.deepEqual(seats(['Huy', 'Lan', 'huy 2']), ['người ngồi ghế số 1', 'Lan', 'người ngồi ghế số 3']);
  assert.deepEqual(seats(['Trần Huy', 'Lê Huy']), ['người ngồi ghế số 1', 'người ngồi ghế số 2']);
  const bank: VoiceBank = { names: ['Huy', 'Văn Huy', 'Thị Huy'], syllables: 'trần lê văn thị huy', toneless: {} };
  assert.deepEqual(seats(['Trần Văn Huy', 'Lê Thị Huy'], bank), ['Văn Huy', 'Thị Huy']);
  assert.deepEqual(seats(['Huy', 'Trần Văn Huy'], bank), ['Huy', 'Văn Huy']);
  assert.deepEqual(seats(['Trần Văn Huy', 'Lê Văn Huy'], bank), ['người ngồi ghế số 1', 'người ngồi ghế số 2']);
});

test('the guest names and the bot names are all recorded (a name no take got right is listed in dropped.txt)', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const dropped = existsSync('scripts/voice/dropped.txt') ? readFileSync('scripts/voice/dropped.txt', 'utf8').split('\n') : [];
  const { VILLAGE_NAMES } = await import('./villageNames');
  const app = /const BOT_NAMES = \[(.*?)\];/s.exec(readFileSync('src/App.tsx', 'utf8'))![1];
  const pool = /const BOT_POOL[^\n]*= \[(.*?)\n\];/s.exec(readFileSync('src/server/realtimeRooms.ts', 'utf8'))![1];
  const bots = [...app.matchAll(/'([^']+)'/g), ...pool.matchAll(/name: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(bots.length >= 40);
  for (const name of [...VILLAGE_NAMES, ...bots].filter((n) => !dropped.includes(n))) assert.equal(one(name), name, name);
});

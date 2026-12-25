import test from 'node:test';
import assert from 'node:assert/strict';
import { VILLAGE_NAMES, drawVillageNames, isOldMachineName, isVillageName, readsAlike, rollVillageName } from './villageNames.ts';
import { safeName } from '../server/names.ts';

test('the pool: short, plain Vietnamese, no two read alike, all pass the server name filter', () => {
  assert.ok(VILLAGE_NAMES.length >= 90);
  for (const name of VILLAGE_NAMES) {
    assert.ok(name.length >= 2 && name.length <= 10, name);
    assert.match(name, /^\p{Lu}[\p{Ll}]*( \p{Lu}[\p{Ll}]*)*$/u, name);
    assert.equal(name, name.normalize('NFC'), name);
    assert.equal(safeName(name), name);
    for (const other of VILLAGE_NAMES) {
      if (other !== name) assert.ok(!other.toLowerCase().includes(name.toLowerCase()), `${name} is inside ${other}`);
    }
  }
});

test('a drawn name never reads like one already at the table', () => {
  assert.equal(drawVillageNames(20).length, new Set(drawVillageNames(20)).size);
  const all = drawVillageNames(VILLAGE_NAMES.length);
  assert.equal(new Set(all).size, VILLAGE_NAMES.length);
  const taken = ['Cu Tèo', 'anh Cu Tí đây', 'Bà'];
  for (let i = 0; i < 200; i++) {
    const name = rollVillageName(taken);
    assert.ok(!taken.some((t) => readsAlike(t, name)), name);
  }
  assert.ok(readsAlike('Cu Tèo 2', 'cu tèo'));
  assert.ok(!readsAlike('Cu Tí', 'Cu Tít'));
});

test('only names the app made up are replaced: a typed one is left alone', () => {
  for (const made of ['Khách 846', 'Guest 12', 'Người Chơi #929', 'Player 3', 'Thợ Săn #4', 'Thợ Săn Đêm']) {
    assert.ok(isOldMachineName(made), made);
    assert.ok(!isVillageName(made), made);
  }
  for (const typed of ['Huy', 'Khách Na', 'Khách 846 đây', 'Người Chơi', 'Thợ Săn Giỏi', 'Cu Tèo']) assert.ok(!isOldMachineName(typed), typed);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import RolePoolPicker from './RolePoolPicker';
import { ALL_ROLE_IDS, generateBalancedRoster } from '../game/rules';
import { ROLES } from '../game/roles';
import type { RoleId } from '../types/game';

const without = (...off: RoleId[]) => ALL_ROLE_IDS.filter((r) => !off.includes(r));
const skipped = (playerCount: number, value: RoleId[] | undefined, solo = false, forced?: RoleId[]) => {
  const html = renderToStaticMarkup(createElement(RolePoolPicker, { value, onChange: () => {}, lang: 'vi', playerCount, solo, forced }));
  return html.match(/data-testid="role-pool-skipped"[^>]*>(.*?)<\/p>/)?.[1] ?? '';
};

test('switching roles off names every other role the dealer can no longer hand out', () => {
  const four = skipped(4, without('doppelganger'));
  for (const name of ['Bảo Vệ', 'Phù Thủy', 'Già Làng']) assert.ok(four.includes(name), `4 seats: ${name} in "${four}"`);
  assert.ok(skipped(5, without('cursed')).includes('Phù Thủy'));
  for (const name of ['Bảo Vệ', 'Phù Thủy', 'Già Làng']) assert.ok(skipped(6, without('cursed')).includes(name), `6 seats: ${name}`);
  // the two roles that are always there are never named
  assert.ok(!/Dân Làng|Ma Sói/.test(four));
});

test('the list agrees with the real dealer: nothing it deals is named as never dealt', () => {
  let seed = 7;
  const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pools = [without('doppelganger'), without('cursed'), without('seer'), without('elder', 'witch'), ['werewolf', 'villager', 'seer'] as RoleId[]];
  for (const n of [4, 5, 6, 7, 8, 12, 17]) {
    for (const pool of pools) {
      const seen = new Set<RoleId>();
      for (let i = 0; i < 300; i++) generateBalancedRoster(n, undefined, rng, pool).forEach((r) => seen.add(r));
      const html = skipped(n, pool);
      for (const role of seen) assert.ok(!html.includes(ROLES[role].name.vi.replace(/\s*\(.*\)\s*$/, '')) || ['werewolf', 'villager'].includes(role), `${n} seats deals ${role}: "${html}"`);
    }
  }
});

test('the callers say what will really be dealt', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  // Solo: the Traitor trade happens only when neither a role nor a storyline was chosen
  assert.match(read('./TitleScreenOverlay.tsx'), /<RolePoolPicker .*solo=\{preferredRole === 'random' && preferredStoryline === 'random_dramatic'\}/);
  // Online: a room started short of its seats is dealt by the people in it
  assert.match(read('./RoomLobbyModal.tsx'), /playerCount=\{participants\.length >= 4 \? participants\.length : liveRoom\.villageSize\}/);
});

test('a role the chosen story or role will put in this match is not struck', () => {
  const line = skipped(4, without('doppelganger'), false, ['bodyguard', 'witch']);
  assert.ok(!line.includes('Bảo Vệ') && !line.includes('Phù Thủy'), line);
  assert.ok(line.includes('Già Làng'), line);
  assert.match(readFileSync(new URL('./TitleScreenOverlay.tsx', import.meta.url), 'utf8'), /<RolePoolPicker forced=\{.*preferredRole.*requiredRoles.*dealtAtSize\(villageSize/);
});

// Every sentence the narrator can be given, against the files on disk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import type { Player, RoleId } from '../types/game';
import { ROLE_CALLOUT_LINES } from '../utils/sound';
import { roleSentence } from '../utils/gmRoles';
import { buildDawnGMAnnouncement, buildDuskGMAnnouncement, type GMAnnouncementData } from './autoGM';
import { GM_CALLS, NAME_LINES, NARRATION, clipUrl, fixedNarration, narrationClips, seatCall, survivorsLine, MAX_SEATS } from './narration';
import { ROLES } from './roles';
import { VOICE_NAMES } from './voiceNames';

const roles = Object.keys(ROLES) as RoleId[];
const fixed = new Set([...fixedNarration(roles), ...Object.values(ROLE_CALLOUT_LINES).map((r) => r.quotes.vi)]);
const onDisk = (line: string) => existsSync(`public${clipUrl(line)}`);

const seat = (i: number, roleId: RoleId = 'villager', isAlive = true): Player =>
  ({ id: `p${i}`, name: `Người ${i}`, avatar: '', roleId, isAlive }) as Player;
const table = (alive: number, size = 20) => Array.from({ length: size }, (_, i) => seat(i + 1, i === 0 ? 'werewolf' : 'villager', i < alive));
const dead = (players: Player[], ids: string[]) => players.map((p) => (ids.includes(p.id) ? { ...p, isAlive: false } : p));

/** The board's words are all there, in order, and each line has its file: by name and by seat. */
function check(board: GMAnnouncementData, label: string) {
  const byName = narrationClips(board.spokenNarration, fixed, board.victims, (n) => board.victims.find((v) => v.seatNumber === n)!.name);
  assert.ok(byName, `${label}: ${board.spokenNarration}`);
  assert.equal(byName.join(' '), board.spokenNarration, label);
  for (const line of narrationClips(board.spokenNarration, fixed, board.victims)!) assert.ok(onDisk(line), `${label}: no file for ${line}`);
  return byName;
}

const dawn = (before: Player[], killed: string[], extra: Partial<Parameters<typeof buildDawnGMAnnouncement>[0]> = {}) =>
  buildDawnGMAnnouncement({ round: 2, beforePlayers: before, afterPlayers: dead(before, killed), nightKilledIds: killed, humanPlayerId: 'p2', lang: 'vi', ...extra });
const dusk = (before: Player[], lynched: string | null, extra: Partial<Parameters<typeof buildDuskGMAnnouncement>[0]> = {}) =>
  buildDuskGMAnnouncement({
    round: 2, beforePlayers: before, afterPlayers: dead(before, lynched ? [lynched] : []), lynchedVictim: before.find((p) => p.id === lynched) ?? null,
    voteCounts: lynched ? { [lynched]: 3 } : {}, isTie: false, humanPlayerId: 'p2', lang: 'vi', ...extra,
  });

test('dawn: none to three dead, then who is left and, unless the match is over, the call to talk', () => {
  assert.deepEqual(check(dawn(table(8, 8), []), 'quiet'), [NARRATION.dawn, NARRATION.peaceful, survivorsLine(8), NARRATION.discuss]);
  assert.deepEqual(check(dawn(table(8, 8), ['p3']), 'one'), [NARRATION.dawn, NAME_LINES.death('Người 3'), survivorsLine(7), NARRATION.discuss]);
  assert.deepEqual(check(dawn(table(8, 8), ['p5', 'p3']), 'two'), [NARRATION.dawn, NARRATION.bloody, NAME_LINES.death('Người 3'), NAME_LINES.also('Người 5'), survivorsLine(6), NARRATION.discuss]);
  check(dawn(table(8, 8), ['p3', 'p5', 'p7']), 'three');
  const over = check(dawn(table(3, 3), ['p2', 'p3']), 'over');
  assert.equal(over.at(-1), survivorsLine(1));
  assert.equal(check(dawn(table(2, 2), ['p1', 'p2']), 'nobody left').at(-1), NARRATION.noSurvivors);
  assert.equal(check(dawn(table(8, 8), [], { round: 3, lastDeathRound: 0 }), 'a quiet day left').at(-1), NARRATION.quietDawn);
});

test('every count of survivors from 0 to 20 has its line', () => {
  for (let n = 0; n <= MAX_SEATS; n++) assert.ok(onDisk(survivorsLine(n)), survivorsLine(n));
  for (let n = 3; n <= MAX_SEATS; n++) check(dawn(table(n), []), `${n} alive`);
});

test('dusk: tie, nobody, the blank vote, a hanging, the warning and the draw', () => {
  const t = table(8, 8);
  assert.deepEqual(check(dusk(t, null, { isTie: true }), 'tie'), [NARRATION.voteOver, NARRATION.tie, NARRATION.sleep]);
  assert.deepEqual(check(dusk(t, null), 'nobody'), [NARRATION.voteOver, NARRATION.noHanging, NARRATION.sleep]);
  check(dusk(t, null, { blankWins: true }), 'blank');
  assert.deepEqual(check(dusk(t, 'p4'), 'hanged'), [NARRATION.voteOver, NAME_LINES.hanged('Người 4'), survivorsLine(7), NARRATION.sleep]);
  assert.equal(check(dusk(table(3, 3), 'p1'), 'over').at(-1), survivorsLine(2));
  assert.equal(check(dusk(t, null, { lastDeathRound: 0 }), 'one quiet day left').at(-1), NARRATION.quietDusk);
  assert.deepEqual(check(dusk(t, null, { round: 3, lastDeathRound: 0 }), 'draw'), [NARRATION.voteOver, NARRATION.noHanging, NARRATION.draw]);
});

test('the moderator: every role call, every night sentence and the role list', () => {
  for (const line of [...Object.values(ROLE_CALLOUT_LINES).map((r) => r.quotes.vi), ...Object.values(GM_CALLS), 'Già Làng thức dậy.', 'Sói Con thức dậy.'])
    assert.deepEqual(narrationClips(line, fixed), [line]);
  const list = narrationClips(roleSentence('vi', ['werewolf', 'werewolf', 'seer', 'villager']), fixed)!;
  assert.deepEqual(list, [NARRATION.roleList, '2 Ma Sói.', '1 Tiên Tri.', '1 Dân Làng.']);
});

test('words this build never recorded are left to the device', () => {
  assert.equal(narrationClips('Trời sáng rồi', fixed), null);
  assert.equal(narrationClips(`${NARRATION.voteOver} Câu lạ.`, fixed), null);
  assert.equal(narrationClips(NAME_LINES.death('Huy'), fixed), null); // no victim to match the name with
});

test('a name with a full stop or the words of the line in it is still one name', () => {
  for (const name of ['Mr. A', 'đã không qua khỏi.', 'Huy!']) {
    const clips = narrationClips(NAME_LINES.death(name), fixed, [{ name, seatNumber: 4 }]);
    assert.deepEqual(clips, [NAME_LINES.death(seatCall(4))]);
  }
});

test('the list of lines and the files match, both ways', () => {
  const calls = [...VOICE_NAMES, ...Array.from({ length: MAX_SEATS }, (_, i) => seatCall(i + 1))];
  const lines = [...fixed, ...calls.flatMap((c) => Object.values(NAME_LINES).map((say) => say(c)))];
  const files = new Map(lines.map((l) => [clipUrl(l).replace('/voice/v1/', ''), l]));
  assert.equal(files.size, new Set(lines).size, 'two lines share a file name');
  const disk = new Set(readdirSync('public/voice/v1'));
  assert.deepEqual([...files].filter(([f]) => !disk.has(f)).map(([, l]) => l), [], 'lines without a file');
  assert.deepEqual([...disk].filter((f) => !files.has(f)), [], 'files without a line');
  const dropped = existsSync('scripts/voice/dropped.txt') ? readFileSync('scripts/voice/dropped.txt', 'utf8') : '';
  assert.ok(VOICE_NAMES.length > 900, `${VOICE_NAMES.length} names; dropped: ${dropped}`);
});

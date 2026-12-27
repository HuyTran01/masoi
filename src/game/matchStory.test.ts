import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StoryArt } from '../components/story/StoryArt.tsx';
import assert from 'node:assert/strict';
import { applyDayLynch, checkWinCondition, resolveNightActions, tallyVotes } from './rules.ts';
import { awardsOf, buildScroll, cleanName, coupleHeld, emptyStory, heirIds, MAX_PAGES, type MatchStory, MIN_PAGES, recordDay, recordNight, VERSES } from './matchStory.ts';
import { ROLES } from './roles.ts';
import { cleanTale, MAX_TALE_BYTES } from '../server/gmTale.ts';
import type { NightActions, Player, RoleId } from '../types/game.ts';

const village = (...roles: RoleId[]): Player[] =>
  roles.map((roleId, i) => ({ id: `p${i}`, name: `N${i}`, avatar: '🙂', roleId, isAlive: true, elderLives: roleId === 'elder' ? 2 : undefined }));

/** Resolves like a match does (rules + recording), so the story is checked against the real outcomes. */
function play(players: Player[]) {
  const game = {
    players,
    story: emptyStory() as MatchStory,
    round: 1,
    night(actions: NightActions, frenzy = false) {
      const before = game.players;
      const { updatedPlayers, result } = resolveNightActions(before, actions, { wolfPupTriggered: frenzy, roundNumber: game.round });
      game.story = recordNight(game.story, { round: game.round, before, after: updatedPlayers, actions, result, frenzy });
      game.players = updatedPlayers;
      return result;
    },
    day(votes: Array<[number, number | null]>) {
      const before = game.players;
      const records = votes.map(([v, t]) => ({ voterId: `p${v}`, targetId: t === null ? '__CAMPFIRE_ABSTAIN__' : `p${t}` }));
      const tally = tallyVotes(records.filter((r) => r.targetId !== '__CAMPFIRE_ABSTAIN__'));
      const after = tally.targetId ? applyDayLynch(before, tally.targetId) : null;
      game.players = after?.updatedPlayers ?? before;
      game.story = recordDay(game.story, {
        round: game.round, before, after: game.players, votes: records, lynchedId: tally.targetId,
        counts: tally.counts, isTie: tally.isTie, elderPenalty: after?.elderLynchedPenalty,
      });
      game.round++;
    },
    text(winner: string, lang: 'vi' | 'en' = 'vi') {
      return buildScroll(game.story, game.players, winner, lang).pages.map((p) => `${p.title}: ${p.lines.join(' ')}`).join('\n');
    },
    events: (k: 'night' | 'day', r: number) => game.story.ch.find((c) => c.k === k && c.r === r)!.ev,
  };
  return game;
}

test('the scroll gives the Mayor two slips only when he cast the vote himself', () => {
  const players = village('villager', 'villager', 'werewolf', 'villager');
  const day = (auto: boolean) => {
    const votes = [{ voterId: 'p0', targetId: 'p2', ...(auto && { auto: true as const }) }, { voterId: 'p1', targetId: 'p2' }];
    const story = recordDay(emptyStory(), {
      round: 1, before: players, after: players.map((p, i) => ({ ...p, isAlive: i !== 2 })), votes, lynchedId: 'p2', counts: { p2: auto ? 2 : 3 }, mayorId: 'p0',
    });
    return story.ch[0].mayor;
  };
  assert.equal(day(false), 0);
  assert.equal(day(true), undefined); // the system voted for him: one vote, as the verdict board counts it
});

test('guard blocks, witch saves, witch poisons', () => {
  const g = play(village('werewolf', 'bodyguard', 'witch', 'villager', 'seer', 'villager'));
  g.night({ wolfTargetId: 'p3', guardTargetId: 'p3', seerTargetId: 'p0' });
  assert.deepEqual(g.events('night', 1), [
    { t: 'seer', by: 4, to: 0, wolf: true },
    { t: 'bite', to: 3, out: 'guard', by: 1 },
  ]);
  g.day([[0, 3], [1, null]]);
  g.round = 2;
  g.night({ wolfTargetId: 'p5', witchHealTargetId: 'p5', witchPoisonTargetId: 'p0', guardTargetId: 'p1' });
  assert.deepEqual(g.events('night', 2), [
    { t: 'bite', to: 5, out: 'heal', by: 2 },
    { t: 'guard', by: 1, to: 1 },
    { t: 'poison', by: 2, to: 0 },
  ]);
  const text = g.text('villagers');
  assert.match(text, /Đêm 1: .*Sói vồ Dân Làng N3, Bảo Vệ N1 đứng che\./);
  assert.match(text, /Sói cắn Dân Làng N5, Phù Thủy N2 cứu sống\./);
  assert.match(text, /Phù Thủy N2 đầu độc Ma Sói N0\./);
  assert.match(text, /Tiên Tri N4 soi N0: đúng là Sói\./);
});

test('pup frenzy bites two, hunter shoots, lovers follow', () => {
  const g = play(village('werewolf', 'wolf_pup', 'hunter', 'cupid', 'villager', 'villager', 'villager', 'villager'));
  g.night({ cupidLovers: ['p4', 'p5'], wolfTargetId: null });
  g.day([[0, 1], [2, 1], [3, 1]]);
  assert.ok(g.events('day', 1).some((e) => e.t === 'frenzy'));
  g.night({ wolfTargetId: 'p2', secondWolfTargetId: 'p4', hunterTargetId: 'p6' }, true);
  const ev = g.events('night', 2);
  assert.deepEqual(ev.filter((e) => e.t === 'bite'), [{ t: 'bite', to: 2, out: 'dead' }, { t: 'bite', to: 4, out: 'dead' }]);
  assert.deepEqual(ev.find((e) => e.t === 'shot'), { t: 'shot', by: 2, to: 6 });
  assert.deepEqual(ev.find((e) => e.t === 'grief'), { t: 'grief', to: 5, with: 4 });
  const text = g.text('werewolves');
  assert.match(text, /Ngày 1: Làng treo trúng Sói Con N1, 3 phiếu\. Sói Con chết/);
  assert.match(text, /Thợ Săn N2 gục xuống, đạn đã ghim hạ Dân Làng N6\./);
  assert.match(text, /Dân Làng N5 chết theo người yêu N4\./);
});

test('cursed turns, elder holds, doppelganger inherits', () => {
  const g = play(village('werewolf', 'cursed', 'doppelganger', 'seer', 'elder', 'villager', 'villager'));
  g.night({ wolfTargetId: 'p1', doppelgangerTargetId: 'p3' });
  assert.deepEqual(g.events('night', 1), [{ t: 'copy', by: 2, to: 3 }, { t: 'bite', to: 1, out: 'turn' }]);
  g.day([[0, 3], [1, 3], [4, 3]]);
  assert.deepEqual(g.events('day', 1), [{ t: 'lynch', to: 3, votes: 3 }, { t: 'heir', by: 2, role: 'seer', from: 3 }]);
  g.night({ wolfTargetId: 'p4' });
  assert.deepEqual(g.events('night', 2), [{ t: 'bite', to: 4, out: 'elder' }]);
  const text = g.text('werewolves');
  assert.match(text, /Bán Sói không chết mà hóa Sói\./);
  assert.match(text, /Làng treo nhầm Tiên Tri N3, 3 phiếu\. Nhân Bản N2 thừa kế vai Tiên Tri\./);
  assert.match(text, /Sói cắn Già Làng N4, cụ còn trụ được\./);
});

test('tanner wins, tie and quiet night read truthfully', () => {
  const g = play(village('werewolf', 'tanner', 'villager', 'villager', 'villager'));
  g.night({ wolfTargetId: null });
  g.day([[0, 2], [2, 0]]);
  assert.deepEqual(g.events('day', 1), [{ t: 'spared', tie: true }]);
  g.night({ wolfTargetId: null });
  g.day([[0, 1], [2, 1], [3, 1], [4, null]]);
  const win = checkWinCondition(g.players, 'p1');
  assert.equal(win.winner, 'tanner');
  const { pages } = buildScroll(g.story, g.players, win.winner!, 'vi');
  assert.match(g.text('tanner'), /Đêm 1: Một đêm không ai ra đi\./);
  assert.match(g.text('tanner'), /Phiếu hòa, không ai bị treo\./);
  assert.match(g.text('tanner'), /Làng treo Kẻ Chán Đời N1, đúng ý hắn, 3 phiếu\./);
  assert.deepEqual(pages.at(-1)!.seats, [1]);
  assert.equal(pages.at(-1)!.art.scene, 'end_tanner');
  assert.deepEqual(pages.at(-1)!.verse, VERSES.vi.tanner.end);
});

test('draw: nobody left, a short match still has at least five pictures', () => {
  const g = play(village('werewolf', 'hunter'));
  g.night({ wolfTargetId: 'p1', hunterTargetId: 'p0' });
  assert.equal(checkWinCondition(g.players).winner, 'draw');
  const { pages, awards } = buildScroll(g.story, g.players, 'draw', 'vi');
  assert.equal(pages.length, MIN_PAGES);
  assert.equal(pages.at(-1)!.lines[1], 'Không ai còn sống.');
  assert.equal(awards[0].title, 'Phát súng để đời');
});

test('awards come only from what happened', () => {
  assert.deepEqual(awardsOf(emptyStory(), [], 'vi'), []);
  const g = play(village('werewolf', 'werewolf', 'villager', 'seer', 'villager', 'villager', 'villager', 'villager'));
  g.night({});
  g.day([[2, 0], [4, 0]]);
  g.night({});
  g.day([[2, 1], [3, 5]]);
  g.night({});
  g.day([[0, 3], [4, 3], [5, 3]]);
  const awards = awardsOf(g.story, g.players.map((p) => p.name), 'vi');
  assert.deepEqual(awards.map((a) => a.title), ['Mắt tinh nhất', 'Oan nhất']);
  assert.equal(awards[0].text, 'N2: bỏ phiếu trúng Sói 2 lần');
  assert.equal(awards[1].text, 'N3: Tiên Tri mà lãnh 3 phiếu treo');
});

/** 20 seats, 10 nights and days: everyone votes every day. */
function longMatch() {
  const roles: RoleId[] = ['werewolf', 'werewolf', 'werewolf', 'werewolf', 'seer', 'witch', 'bodyguard', 'hunter', ...Array<RoleId>(12).fill('villager')];
  const g = play(village(...roles).map((p, i) => ({ ...p, id: `p${i}`, name: `Người chơi tên rất dài ${i}` })));
  for (let r = 1; r <= 10; r++) {
    g.night({ wolfTargetId: `p${8 + r}`, guardTargetId: `p${8 + r}`, seerTargetId: `p${r % 4}`, hunterTargetId: 'p0' });
    g.day(Array.from({ length: 20 }, (_, i): [number, number | null] => [i, null]));
  }
  return g;
}

test('20 seats, 10 nights: at most twelve pictures, no sentence lost, small on the wire', () => {
  const g = longMatch();
  const { pages } = buildScroll(g.story, g.players, 'villagers', 'vi');
  assert.equal(pages.length, MAX_PAGES);
  const body = pages.flatMap((p) => p.lines).join(' ');
  assert.equal(body.match(/đứng che\./g)!.length, 10);
  assert.equal(body.match(/Cả làng không treo ai\./g)!.length, 10);
  const bytes = Buffer.byteLength(JSON.stringify(g.story));
  console.log(`story of 20 seats x 10 nights: ${bytes} bytes`);
  assert.ok(bytes < 16_000, `story too big: ${bytes}`);
});

test('one night, several deeds: each gets a picture, and a hanging knows its wolf, its mayor and its block', () => {
  const g = play(village('werewolf', 'witch', 'seer', 'villager', 'villager', 'werewolf', 'villager'));
  g.night({ wolfTargetId: 'p3', witchPoisonTargetId: 'p3', seerTargetId: 'p0' });
  g.day([[1, 0], [2, 0], [4, 0]]);
  g.night({ wolfTargetId: null });
  g.day([[1, 5], [2, 5], [4, 5]]);
  const pages = buildScroll(g.story, g.players, 'villagers', 'vi').pages;
  const night = pages.find((p) => p.key === 'night-1')!;
  assert.equal(night.art.scene, 'kill');
  assert.deepEqual(night.extras!.map((x) => x.scene), ['poison', 'seer']);
  assert.equal(night.extras![1].wolf, true);
  const [first, second] = pages.filter((p) => p.art.scene === 'lynch').map((p) => p.art);
  assert.deepEqual([first.wolf, first.variant, first.climax, first.voters], [true, 0, undefined, [1, 2, 4]]);
  assert.deepEqual([second.variant, second.climax], [1, true]);
});

test('every print shows only the people of its own step', () => {
  const table = ['werewolf', 'witch', 'bodyguard', 'seer', 'villager', 'werewolf', 'villager'] as RoleId[];
  const g = play(village(...table));
  g.night({ wolfTargetId: 'p1', witchHealTargetId: 'p1', guardTargetId: 'p2', seerTargetId: 'p0' });
  g.day([[1, 0], [2, 0], [3, 0]]);
  g.night({ wolfTargetId: 'p4' });
  g.day([[1, 5], [2, 5], [3, 5]]);
  // Nobody left: the wolf takes the hunter, whose pinned shot takes the wolf.
  const d = play(village('werewolf', 'hunter'));
  d.night({ wolfTargetId: 'p1', hunterTargetId: 'p0' });
  for (const [game, winner] of [[g, 'villagers'], [g, 'werewolves'], [d, 'draw']] as const) {
    const scroll = buildScroll(game.story, game.players, winner, 'vi');
    const people = game.players.map((p) => ({ name: p.name, roleName: p.roleId }));
    for (const page of scroll.pages) {
      const listed = new Set<number | undefined>([...(page.seats ?? []), ...[page.art, ...(page.extras ?? [])].flatMap((a) => [a.to, a.by, ...(a.voters ?? [])])]);
      if (page.art.scene === 'cast') game.players.forEach((_, i) => listed.add(i));
      const svg = renderToStaticMarkup(React.createElement(StoryArt, { art: page.art, extras: page.extras, seats: page.seats, people, title: page.title, label: '' }));
      for (const [, seat] of svg.matchAll(/data-seat="(\d+)"/g)) assert.ok(listed.has(Number(seat)), `${winner} ${page.key}: seat ${seat} is drawn but not part of this step`);
    }
    if (winner === 'draw') assert.deepEqual(scroll.pages.at(-1)!.seats, [1]);
  }
});

test('saving oneself is told once, not as two people', () => {
  const g = play(village('werewolf', 'witch', 'bodyguard', 'villager', 'seer'));
  g.night({ wolfTargetId: 'p1', witchHealTargetId: 'p1', guardTargetId: 'p2' });
  g.day([]);
  g.night({ wolfTargetId: null, guardTargetId: 'p3' });
  g.day([]);
  g.night({ wolfTargetId: 'p2', guardTargetId: 'p2' });
  assert.match(g.text('villagers'), /Sói cắn Phù Thủy N1, nhưng tự cứu được mình\. Bảo Vệ N2 tự canh cho mình\./);
  assert.match(g.text('villagers'), /Sói vồ Bảo Vệ N2, nhưng tự che được cho mình\./);
  assert.match(g.text('villagers', 'en'), /N1 the Witch, who healed themself\..*N2 the Bodyguard, who held them off\./s);
});

test('a re-run resolution replaces its page instead of doubling it', () => {
  const g = play(village('werewolf', 'villager', 'villager', 'villager'));
  g.night({ wolfTargetId: 'p1' });
  g.players = village('werewolf', 'villager', 'villager', 'villager');
  g.night({ wolfTargetId: 'p2' });
  assert.equal(g.story.ch.length, 1);
});

test('names are foreign data', () => {
  assert.equal(cleanName('<b>&"x\u0000\u202E\uD800'), '<b>&"x');
  assert.equal([...cleanName('🐺'.repeat(60))].length, 48);
  assert.equal(cleanName('Nguyễn Hoàng Thiên Bảo Ngọc Anh Thư'), 'Nguyễn Hoàng Thiên Bảo Ngọc Anh Thư'); // captions print a seat name whole
});

test('couplets are luc bat: 6 then 8 syllables, the 6th ones rhyme', () => {
  const rhyme = (w: string) => w.normalize('NFD').replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '').normalize('NFC').replace(/[^\p{L}]/gu, '').replace(/^(ngh|ng|nh|ch|gh|gi|kh|ph|th|tr|qu|[bcdđghklmnpqrstvx])/u, '');
  for (const side of Object.values(VERSES.vi)) {
    for (const [six, eight] of [side.open, side.end]) {
      const a = six.split(/\s+/);
      const b = eight.split(/\s+/);
      assert.equal(a.length, 6, six);
      assert.equal(b.length, 8, eight);
      // same vowel family: "ình/ình", "ơi" (hơi/nơi)
      assert.equal(rhyme(a[5]), rhyme(b[5]), `${six} / ${eight}`);
    }
  }
});

test('heirIds names the Doppelgängers who took a role, and nobody in an old match without a story', () => {
  const players = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const story: MatchStory = { v: 1, ch: [{ k: 'day', r: 1, roles: [], ev: [{ t: 'copy', by: 0, to: 1 }, { t: 'heir', by: 2, role: 'seer', from: 1 }] }] };
  assert.deepEqual(heirIds(story, players), ['c']);
  assert.deepEqual(heirIds(null, players), []);
  assert.deepEqual(heirIds(undefined, players), []);
});

// ---- The moderator's table: no ballots, only who was hanged. ----

const names = (s: MatchStory, players: Player[], winner: string, lang: 'vi' | 'en' = 'vi') =>
  buildScroll(s, players, winner, lang).pages.map((p) => p.lines.join(' ')).join('\n');

test('a day without ballots names the hanged, prints no number and praises nobody for voting', () => {
  const before = village('villager', 'werewolf', 'villager', 'villager', 'villager');
  const hang = applyDayLynch(before, 'p0');
  const story = recordDay(emptyStory(), { round: 1, before, after: hang.updatedPlayers, votes: [], lynchedId: 'p0', counts: {} });
  for (const lang of ['vi', 'en'] as const) {
    assert.match(names(story, hang.updatedPlayers, 'werewolves', lang), lang === 'vi' ? /treo nhầm Dân Làng N0\./ : /wrongly hanged N0 the Villager\./);
    assert.doesNotMatch(names(story, hang.updatedPlayers, 'werewolves', lang), /phiếu|vote/);
    assert.deepEqual(buildScroll(story, hang.updatedPlayers, 'werewolves', lang).awards, []);
  }
});

test('a tie the table only counted still shows the two it could not split', () => {
  const players = village('villager', 'werewolf', 'villager', 'villager');
  const story = recordDay(emptyStory(), { round: 1, before: players, after: players, votes: [], lynchedId: null, counts: { p3: 2, p1: 2, p0: 1 }, isTie: true });
  const day = buildScroll(story, players, 'draw', 'vi').pages.find((p) => p.key === 'day-1')!;
  assert.deepEqual([day.art.scene, day.art.to, day.art.by], ['spared', 3, 1]);
});

test('a death with no deed behind it is still told, plainly', () => {
  const before = village('villager', 'werewolf', 'villager', 'villager');
  const after = before.map((p) => (p.id === 'p2' ? { ...p, isAlive: false } : p));
  const night = recordNight(emptyStory(), { round: 2, before, after, actions: {} as NightActions, result: { killedPlayerIds: ['p2'], savedPlayerIds: [], summary: [] } });
  const day = recordDay(emptyStory(), { round: 2, before, after, votes: [], lynchedId: null, counts: {} });
  for (const story of [night, day]) {
    assert.match(names(story, after, 'draw'), /Dân Làng N2 đã rời cuộc chơi\./);
    assert.match(names(story, after, 'draw', 'en'), /N2 the Villager is out of the game\./);
    const page = buildScroll(story, after, 'draw', 'vi').pages.find((p) => p.art.scene === 'fell')!;
    const svg = renderToStaticMarkup(React.createElement(StoryArt, { art: page.art, people: after.map((p) => ({ name: p.name, roleName: '' })), title: page.title, label: '' }));
    assert.match(svg, />N2</);
  }
});

/** The moderator's device records and the server rebuilds field by field: nothing real may be refused or changed. */
test('every story a moderator can record passes the server check unchanged, up to 20 seats', () => {
  let seed = 11;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const roleIds = Object.keys(ROLES) as RoleId[];
  let biggest = 0;
  for (let match = 0; match < 300; match++) {
    const size = 4 + (match % 17);
    let players = village(...Array.from({ length: size }, (_, i): RoleId => (i === 0 ? 'werewolf' : roleIds[(i + match) % roleIds.length])));
    players = players.map((p) => ({ ...p, name: 'Nguyễn Hoàng Thiên Bảo Ngọc Anh Thư' }));
    let story = emptyStory();
    let frenzy = false;
    for (let round = 1; round <= 20 && !checkWinCondition(players).isOver; round++) {
      const living = players.filter((p) => p.isAlive);
      const any = () => (rnd(3) ? living[rnd(living.length)].id : null);
      const actions: NightActions = {
        wolfTargetId: any(), secondWolfTargetId: any(), guardTargetId: any(), seerTargetId: any(), witchHealTargetId: null, witchPoisonTargetId: rnd(4) ? null : any(),
        cupidLovers: round === 1 && living.length > 2 ? [living[1].id, living[2].id] : null, doppelgangerTargetId: round === 1 ? any() : null, hunterTargetId: any(),
      };
      actions.witchHealTargetId = rnd(3) ? null : actions.wolfTargetId;
      const night = resolveNightActions(players, actions, { wolfPupTriggered: frenzy, roundNumber: round });
      story = recordNight(story, { round, before: players, after: night.updatedPlayers, actions, result: night.result, frenzy });
      players = night.updatedPlayers;
      frenzy = Boolean(night.result.wolfPupTriggeredNextNight);
      if (checkWinCondition(players).isOver) break;
      const left = players.filter((p) => p.isAlive);
      const hanged = rnd(4) ? left[rnd(left.length)].id : null;
      const day = hanged ? applyDayLynch(players, hanged) : null;
      const after = day?.updatedPlayers ?? players;
      story = recordDay(story, { round, before: players, after, votes: [], lynchedId: hanged, counts: hanged ? {} : { [left[0].id]: 1, [left[1].id]: 1 }, isTie: !hanged, elderPenalty: day?.elderLynchedPenalty });
      players = after;
    }
    if (!story.ch.length) continue; // dealt already won
    const tale = { story, cast: players.map((p) => ({ name: p.name, roleId: p.roleId, isAlive: p.isAlive })) };
    biggest = Math.max(biggest, JSON.stringify(tale).length);
    const sent = cleanTale(JSON.parse(JSON.stringify(tale)));
    assert.ok(sent, `match ${match} refused`);
    const bare = story.ch.map(({ votes, ...c }) => c);
    assert.deepEqual(sent.story.ch, JSON.parse(JSON.stringify(bare)), `match ${match} changed`);
    // every death is told
    const told = new Set(story.ch.flatMap((c) => c.ev.flatMap((e) => (e.t === 'lynch' || e.t === 'grief' || e.t === 'shot' || e.t === 'poison' || e.t === 'fell' || (e.t === 'bite' && e.out === 'dead') ? [e.to] : []))));
    players.forEach((p, i) => assert.ok(p.isAlive || told.has(i), `match ${match}: seat ${i} (${p.roleId}) dies untold`));
  }
  assert.ok(biggest < MAX_TALE_BYTES / 2, `biggest tale ${biggest} bytes`);
});

test('a Wolf Pup who falls last promises no double bite: there is no next night', () => {
  const players = village('villager', 'wolf_pup', 'villager', 'villager');
  const hang = applyDayLynch(players, 'p1');
  const story = recordDay(emptyStory(), { round: 1, before: players, after: hang.updatedPlayers, votes: [], lynchedId: 'p1', counts: {} });
  assert.doesNotMatch(names(story, hang.updatedPlayers, 'villagers'), /cắn hai người/);
  // one that does not end the match still does
  const later = recordDay(story, { round: 2, before: hang.updatedPlayers, after: hang.updatedPlayers, votes: [], lynchedId: null, counts: {} });
  assert.match(names(later, hang.updatedPlayers, 'villagers'), /cắn hai người/);
});

test('the couple is not said to have kept going a match that ended on that very day', () => {
  const p = (id: string, roleId: RoleId, extra: Partial<Player> = {}): Player => ({ id, name: id, avatar: '', roleId, isAlive: true, ...extra });
  const table = [p('w1', 'werewolf', { loverId: 'v' }), p('w2', 'werewolf'), p('v', 'villager', { loverId: 'w1' }), p('t', 'tanner'), p('x', 'villager')];
  const after = table.map((s) => (s.id === 't' ? { ...s, isAlive: false } : s));
  // hanging the Tanner leaves two Wolves of four with the couple across the sides, and the Tanner has won
  const ended = recordDay(emptyStory(), { round: 1, before: table, after, votes: [], lynchedId: 't', counts: { t: 3 } });
  assert.equal(coupleHeld(ended, after), null);
  assert.equal(coupleHeld(ended, after, true)?.k, 'day', 'while it runs, the moderator is told');
  const on = recordNight(ended, { round: 2, before: after, after, actions: {} as never, result: { killedPlayerIds: [] } as never });
  assert.deepEqual(coupleHeld(on, after), { k: 'day', r: 1, a: 0, b: 2 });
});

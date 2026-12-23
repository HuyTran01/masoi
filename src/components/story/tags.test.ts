// Every name tag of every print stays inside the frame and off every other tag, from the smallest table to 20.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StoryArt } from './StoryArt.tsx';
import type { SceneKind, StoryScene } from '../../game/matchStory.ts';
import type { RoleId } from '../../types/game.ts';

type Box = { x: number; y: number; w: number; h: number };
const HATS = ['none', 'witch', 'knight', 'straw', 'antlers', 'pirate', 'crown'];
const table = (names: (i: number) => string, dead: number[] = []) =>
  Array.from({ length: 20 }, (_, i) => ({ name: names(i), roleName: 'Dân Làng', hat: HATS[i % 7], alive: !dead.includes(i) }));
const NAMES = [(i: number) => `Nguyễn Hoàng Phương Uyên ${i}`, (i: number) => `An ${i}`, (i: number) => `WWWWWWWWWWWWWWWWWWWW ${i} (Bot)`];
const roles = (r: RoleId) => Array<RoleId>(20).fill(r);
const upTo = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);

/** Name tags (and the count of those left out) as printed. */
function tags(svg: string): Box[] {
  return [...svg.matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="22" fill="[^"]+" stroke="[^"]+" stroke-width="2.4"/g)]
    .map(([, x, y, w]) => ({ x: +x, y: +y, w: +w, h: 22 }));
}

function check(label: string, art: StoryScene, opts: { seats?: number[]; people?: ReturnType<typeof table>; extras?: StoryScene[]; lang?: 'vi' | 'en' } = {}) {
  for (const people of opts.people ? [opts.people] : NAMES.map((n) => table(n))) {
    const title = opts.lang === 'en' ? 'THE VILLAGE WINS' : 'DÂN LÀNG THẮNG';
    const svg = renderToStaticMarkup(React.createElement(StoryArt, { art, extras: opts.extras, seats: opts.seats, people, title, label: '', lang: opts.lang }));
    const all = tags(svg);
    // What no tag may cover: the title banner and, on the wolves' print, the howling head.
    const [, bx, by, bw, bh] = svg.match(/<rect data-banner="" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!;
    const keepOut: Box[] = [{ x: +bx, y: +by, w: +bw, h: +bh }];
    if (art.scene === 'end_werewolves') keepOut.push({ x: 224, y: 20, w: 98, h: 90 });
    const hit = (a: Box, b: Box) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
    for (const [i, a] of all.entries()) {
      // The main picture's frame, or the strip of small pictures under it.
      const [top, bottom] = a.y >= 297 ? [302, 396] : [10, 289];
      assert.ok(a.x >= 10 && a.x + a.w <= 390.01 && a.y >= top && a.y + a.h <= bottom, `${label}: tag leaves the frame ${JSON.stringify(a)}`);
      for (const b of keepOut) assert.ok(!hit(a, b), `${label}: tag on the banner or the wolf's head ${JSON.stringify(a)}`);
      for (const b of all.slice(i + 1)) assert.ok(!hit(a, b), `${label}: tags overlap ${JSON.stringify(a)} ${JSON.stringify(b)}`);
    }
    // Winners there is no room for are counted in words: "+8" read as points won.
    if (art.scene === 'end_werewolves' || art.scene === 'end_villagers') {
      assert.ok(!/>\+\d+</.test(svg), `${label}: a bare +N`);
      const drawn = new Set([...svg.matchAll(/data-seat="(\d+)"/g)].map((m) => m[1])).size;
      const left = (opts.seats?.length ?? 0) - drawn;
      if (left > 0) assert.ok(svg.includes(opts.lang === 'en' ? `>and ${left} more<` : `>và ${left} người nữa<`), `${label}: ${left} left out but not told`);
    }
  }
}

/** Collects every failing case, so one run shows the whole class. */
function sweep(cases: Array<() => void>) {
  const bad = cases.flatMap((c) => {
    try { c(); return []; } catch (e) { return [(e as Error).message.split('\n')[0]]; }
  });
  assert.equal(bad.length, 0, `${bad.length}/${cases.length} cases\n${bad.slice(0, 12).join('\n')}`);
}

test('winners: any number alive and fallen, wolves and village', () => {
  const cases: Array<() => void> = [];
  for (const [scene, role] of [['end_werewolves', 'werewolf'], ['end_villagers', 'villager']] as const) {
    for (let alive = 0; alive <= 19; alive++) {
      for (let dead = 0; alive + dead <= 19; dead++) {
        if (alive + dead === 0) continue;
        const fallen = upTo(dead, alive);
        for (const n of NAMES) for (const lang of ['vi', 'en'] as const) cases.push(() => check(`${scene} ${alive} alive ${dead} fallen ${lang}`, { scene, roles: roles(role) }, { seats: upTo(alive + dead), people: table(n, fallen), lang }));
      }
    }
  }
  sweep(cases);
});

test('tanner, lovers, draw', () => {
  const cases: Array<() => void> = [];
  for (let v = 0; v <= 19; v++) cases.push(() => check(`tanner ${v} voters`, { scene: 'end_tanner', roles: roles('tanner'), voters: upTo(v, 1) }, { seats: [0] }));
  cases.push(() => check('lovers', { scene: 'end_lovers', roles: roles('villager') }, { seats: [0, 1] }));
  cases.push(() => check('draw', { scene: 'end_draw', roles: roles('villager') }, { seats: [0] }));
  cases.push(() => check('draw, nobody', { scene: 'end_draw', roles: roles('villager') }, { seats: [] }));
  sweep(cases);
});

const NIGHT: SceneKind[] = ['quiet', 'spared', 'kill', 'guard', 'heal', 'turn', 'elder', 'poison', 'shot', 'grief', 'cupid', 'copy', 'seer', 'heir'];

test('every deed, alone and with up to two more under it, also on oneself', () => {
  const cases: Array<() => void> = [];
  for (const scene of NIGHT) {
    for (const [to, by] of [[0, 1], [18, 19], [3, 3]]) {
      const art: StoryScene = { scene, to, by, roles: roles('villager'), night: true };
      cases.push(() => check(`${scene} ${to}/${by}`, art));
      for (const other of NIGHT) {
        const small: StoryScene = { scene: other, to: 4, by: 5, roles: roles('villager'), when: 'Night 12' };
        cases.push(() => check(`${scene} + ${other}`, art, { extras: [small] }));
        cases.push(() => check(`${scene} + 2x ${other}`, art, { extras: [small, { ...small, to, by }] }));
      }
    }
  }
  sweep(cases);
});

test('hangings: up to nineteen voters, every block', () => {
  const cases: Array<() => void> = [];
  for (let v = 0; v <= 19; v++) {
    for (const look of [{ variant: 0 }, { variant: 1 }, { variant: 2 }, { climax: true }]) {
      for (const wolf of [true, false]) {
        cases.push(() => check(`lynch ${v} voters ${JSON.stringify(look)}`, { scene: 'lynch', to: 0, roles: roles('villager'), voters: upTo(v, 1), mayor: 1, wolf, ...look }));
      }
    }
  }
  sweep(cases);
});

test('the roll call and the stones, any table', () => {
  const cases: Array<() => void> = [];
  for (let n = 0; n <= 20; n++) {
    for (const scene of ['cast', 'memorial'] as const) cases.push(() => check(`${scene} of ${n}`, { scene, roles: roles('villager') }, { seats: upTo(n) }));
  }
  sweep(cases);
});

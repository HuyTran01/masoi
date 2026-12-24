// The other deeds of the same night or day, one small picture each under the main print: who, with what, to whom.
import React from 'react';
import { emblemMarkup } from '../art/emblems.ts';
import { band, circle, fill, HOE, INK, IVORY, lens, line, part, PAPER, rays, shape, SON } from '../art/kit.ts';
import type { StoryScene } from '../../game/matchStory';
import { BODY_FONT, Bust, CLAWS, gourdArt, heart, lotus, NameTag, Raw, shieldArt, skull, thread, WOLF, WOOD, type Mood, type StoryPerson } from './puppet';

export const STRIP_H = 100;

const cross = band('M-20-18h40', WOOD, 5) + band('M0-26v16', WOOD, 4) + line('M-16-16v34l-4 6m4-6v8M0-10v24l-4 6m4-6v8M16-16v34l-4 6m4-6v8', 1.8);
const gun = shape('M-24 2L-30 18Q-16 18-8 8L2 6V-2L-12-3Q-20-2-24 2Z', '#6a3f18') + part('M0-3H24V4H0Z', '#4a4450', 2) + rays(28, 0, 4, 8, SON, 4, 9, 2.6);
const balance = band('M0-18V20', WOOD, 4) + band('M-24-12H24', WOOD, 4) + [-24, 24].map((x) => line(`M${x}-12l-9 18M${x}-12l9 18`, 1.6) + shape(`M${x - 11} 6h22q-2 9-11 9t-11-9Z`, HOE)).join('');
/** The seer's ball: red wolf eyes, or a lotus. */
export const sight = (wolf: boolean, r: number) =>
  circle(0, 0, r, '#e8e0f2', 2.6) +
  (wolf
    ? [-1, 1].map((k) => shape(`M${k * r * 0.14} ${-r * 0.02}Q${k * r * 0.45} ${-r * 0.52} ${k * r * 0.82} ${-r * 0.3}Q${k * r * 0.62} ${r * 0.16} ${k * r * 0.14} ${-r * 0.02}Z`, '#e2331d') + fill(lens(k * r * 0.46, -r * 0.14, r * 0.3, 90, r * 0.06), INK)).join('')
    : lotus(0, r * 0.42, r / 30));

function symbolOf(art: StoryScene): string {
  switch (art.scene) {
    case 'kill': return CLAWS;
    case 'turn': return CLAWS + part('M-10-26l4-14 8 12 8-12 4 14Z', SON, 2);
    case 'elder': return band('M-12-26L10 26', WOOD, 7) + heart(14, -14, 0.6);
    case 'guard': return `<g transform="scale(.52)">${shieldArt}</g>`;
    case 'heal': return `<g transform="translate(0 -4) scale(.34)">${gourdArt('#d8301f', '#ffb59a')}</g>` + fill([[18, -8, -30], [20, 8, 10], [-18, -6, 210]].map(([x, y, a]) => lens(x, y, 12, a, 5)).join(''), '#4f9a72');
    case 'poison': return `<g transform="translate(-7 -4) scale(.34)">${gourdArt('#1d1820', '#8d7f98')}</g>` + skull(13, -10, 0.65);
    case 'shot': return gun;
    case 'grief': return thread('M-28 14Q0 30 28 14') + heart(0, -4, 1) + line('M2-16l-6 10 8 6-5 12', 3, IVORY);
    case 'cupid': return thread('M-30 8Q0 34 30 8') + heart(0, -4, 1);
    case 'seer': return sight(Boolean(art.wolf), 24);
    case 'copy': return circle(0, 0, 20, '#cfe2da', 3) + line('M-10-6l13-7M-7 6l19-9', 2.6, IVORY);
    case 'heir': return circle(0, 0, 22, IVORY, 3) + `<g transform="translate(-20 -20) scale(.83)">${emblemMarkup(art.roles[art.to ?? 0] ?? 'villager')}</g>`;
    case 'lynch': return cross;
    case 'fell': return skull(0, -6, 1.1);
    case 'spared': return balance;
    default: return '';
  }
}

/** Who stands left and right of the deed, and how each looks. */
function cast(art: StoryScene): { left?: number; wolves?: boolean; right?: number; leftMood?: Mood; rightMood?: Mood; leftDead?: boolean; rightDead?: boolean; arrow: boolean } {
  const { scene, to, by } = art;
  switch (scene) {
    case 'kill': return { wolves: true, right: to, rightDead: true, arrow: true };
    case 'turn': case 'elder': return { wolves: true, right: to, rightMood: 'scared', arrow: true };
    case 'guard': return { left: by === to ? undefined : by, right: to, leftMood: 'angry', rightMood: 'scared', arrow: false };
    case 'heal': return { left: by === to ? undefined : by, right: to, rightMood: 'scared', arrow: by !== to };
    case 'poison': return { left: by, leftMood: 'angry', right: to, rightDead: true, arrow: true };
    case 'shot': return { left: by, leftDead: true, right: to, rightDead: true, arrow: true };
    case 'grief': return { left: by, leftDead: true, right: to, rightDead: true, arrow: false };
    case 'cupid': return { left: to, right: by, arrow: false };
    case 'heir': return { left: to, leftDead: true, right: by, arrow: true };
    case 'spared': return { left: to, right: by, leftMood: 'scared', rightMood: 'scared', arrow: false };
    case 'lynch': case 'fell': return { right: to, rightDead: true, arrow: false };
    default: return { left: by, right: to, arrow: true };
  }
}

function Box({ art, people, x, w }: { art: StoryScene; people: StoryPerson[]; x: number; w: number }) {
  const c = cast(art);
  const mid = x + w / 2;
  const off = Math.min(w / 2 - 47, 100);
  const bust = (seat: number | undefined, cx: number, mood: Mood | undefined, dead: boolean | undefined, ears: boolean) =>
    seat === undefined || seat < 0 || !people[seat] ? null : (
      <>
        <g transform={`translate(${cx} 344) scale(.6)`}>
          <Bust p={people[seat]} seat={seat} mood={mood} dead={dead} wolf={ears} />
        </g>
        <NameTag x={cx} y={370} name={people[seat].name} fit={w > 200 ? 100 : 68} max={w > 200 ? 16 : 10} />
      </>
    );
  return (
    <g>
      <rect x={x} y={302} width={w - 4} height={94} fill={art.night ? '#b9c8c4' : IVORY} stroke={INK} strokeWidth={3} />
      {bust(c.left, mid - off - 2, c.leftMood, c.leftDead, false)}
      {c.wolves && <Raw m={`<g transform="translate(${mid - off - 2} 346) scale(.36)">${WOLF}</g>`} />}
      <Raw m={`<g transform="translate(${mid - 2} 342)">${symbolOf(art)}</g>` + (c.arrow ? line(`M${mid - 12} 377h18l-6-5m6 5l-6 5`, 3) : '')} />
      {bust(c.right, mid + off - 2, c.rightMood, c.rightDead, art.scene === 'turn')}
      {art.scene === 'heal' && <Raw m={`<g transform="translate(${mid + off + 8} 352) scale(.6)">${CLAWS}</g>`} />}
      {art.when && (
        <g>
          <rect x={mid - 32} y={302} width={60} height={17} fill={SON} stroke={INK} strokeWidth={2} />
          <text x={mid - 2} y={315} textAnchor="middle" fontFamily={BODY_FONT} fontWeight={700} fontSize={12} fill={IVORY} stroke="none">{art.when}</text>
        </g>
      )}
    </g>
  );
}

export function Strip({ extras, people }: { extras: StoryScene[]; people: StoryPerson[] }) {
  const w = extras.length > 1 ? 198 : 396;
  return (
    <>
      <rect x={0} y={297} width={400} height={103} fill={PAPER} />
      {extras.slice(0, 2).map((art, i) => (
        <Box key={i} art={art} people={people} x={4 + i * 198} w={w} />
      ))}
    </>
  );
}

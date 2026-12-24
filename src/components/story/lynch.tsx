// A hanging is a marionette hoisted on its control strings (never a noose). Three blocks take turns and the one
// that ends the wolves is printed larger. With the words covered: a wolf's shadow = the village was right,
// falling white blossoms and a bowed head = it was wrong. Only ever drawn at game_over, so nothing leaks.
import React from 'react';
import { band, circle, comb, fill, hatch, HOE, INK, IVORY, lens, line, part, rays, SKIN, SON, type Pt } from '../art/kit.ts';
import { puppetCosmetics } from '../village3d/puppet/puppetSpec';
import type { StoryScene } from '../../game/matchStory';
import {
  A, backdrop, banyan, Bust, Figure, handAt, NameTag, Raw, roof, slip, spotTilt, WOLF_SHADOW, WOOD, type Mood, type StoryPerson,
} from './puppet';

/** Top of each hat in portrait units (the head's centre is 0). */
export const HAT_TOP: Record<string, number> = { none: -38, witch: -62, knight: -52, straw: -46, antlers: -36, pirate: -52, crown: -50 };

type Verdict = 'wolf' | 'wrong' | 'tanner';

const blossom = (x: number, y: number, r: number) =>
  [0, 72, 144, 216, 288].map((a) => circle(x + Math.cos((a * Math.PI) / 180) * r, y + Math.sin((a * Math.PI) / 180) * r, r * 0.72, '#fffaf0', 1.6)).join('') + circle(x, y, r * 0.5, HOE, 1.4);

const BLOSSOMS = [[36, 84, 6], [92, 130, 5], [70, 190, 4.5], [330, 62, 6], [362, 118, 4.5], [296, 190, 5], [128, 64, 4], [272, 96, 4]]
  .map(([x, y, r]) => blossom(x, y, r))
  .join('');

/** The dinh wall the shadow falls on. */
const wall = (x: number, w: number) =>
  part(`M${x} 92H${x + w}V238H${x}Z`, '#d9b57a', 3) +
  part(`M${x - 14} 96Q${x + w / 2} 64 ${x + w + 14} 96L${x + w} 104Q${x + w / 2} 82 ${x} 104Z`, SON, 3) +
  hatch(comb([x + 24, 90], [x + w - 24, 90], 11, 12, 96, 84), IVORY) +
  line(`M${x + 14} 112v122M${x + w - 14} 112v122`, 4, WOOD);

/** The wolf that was inside, thrown on the wall, its eyes still red. */
const wolfShadow = (x: number, y: number, s: number) =>
  `<g transform="translate(${x} ${y}) rotate(-18) scale(${s})" opacity=".82">${WOLF_SHADOW}</g>` +
  `<g transform="translate(${x} ${y}) rotate(-18) scale(${s})">${circle(80, -52, 7, '#e2331d', 0)}${circle(80, -52, 2.4, HOE, 0)}</g>`;

/** A cut-out shadow of the puppet, long and leaning, for the low-sun block. */
const longShadow = (x: number) =>
  `<g transform="translate(${x} 236) skewX(-26) scale(1 1.12)" opacity=".34">${circle(0, -128, 24, INK, 0)}${part('M-22-106L22-106L34-30L18-24L14 0H6L2-28H-6L-10 0H-18L-20-30L-34-34Z', INK, 0)}${line('M-22-92L-58-72M22-92L58-72', 9)}</g>`;

/** A table that does not record votes (the moderator's) still has a village watching: backs of people, nobody in
 *  particular and no slips, so no number is claimed. Heads bow after a wrong one, fists rise for a wolf. */
export const crowdBacks = (verdict: Verdict) =>
  [34, 76, 116, 284, 324, 366, 56, 98, 302, 344]
    .map((x, i) => {
      const front = i > 5;
      const bowed = verdict === 'wrong';
      const y = (front ? 282 : 268) + (bowed ? 5 : 0) - (i % 3) * 2;
      const robe = [SON, '#2f5d62', WOOD, '#6a4a7a', '#4f7a3a', '#8a3b22'][i % 6];
      const hx = x + (bowed ? (x < 200 ? 4 : -4) : 0);
      const hy = y - 12 + (bowed ? 3 : 0);
      // Ears and a neck are what make a dark round shape read as a head seen from behind.
      const head =
        part(`M${hx - 4} ${hy + 6}h8v8h-8Z`, SKIN, 1.8) +
        [-11, 11].map((d) => circle(hx + d, hy + 1, 3.4, SKIN, 1.8)).join('') +
        circle(hx, hy, 11, '#2b211d', 2.2) +
        (i % 3 === 0 ? circle(hx, hy + 3, 4.6, INK, 1.4) : '') +
        (i % 3 === 1 ? part(`M${hx - 19} ${hy - 2}L${hx} ${hy - 20}L${hx + 19} ${hy - 2}Q${hx} ${hy + 4} ${hx - 19} ${hy - 2}Z`, '#d9b57a', 2.4) + line(`M${hx} ${hy - 20}L${hx - 8} ${hy}M${hx} ${hy - 20}L${hx + 8} ${hy}`, 1) : '') +
        (i % 3 === 2 ? band(`M${hx - 10} ${hy - 4}q10-5 20 0`, i % 2 ? HOE : SON, 4) : '');
      return (
        (verdict === 'wolf' && i % 3 === 0 ? band(`M${x + 12} ${y + 8}L${x + 20} ${y - 20}`, robe, 7) + circle(x + 21, y - 24, 5.5, SKIN, 2) : '') +
        part(`M${x - 21} 297V${y + 12}Q${x - 19} ${y + 1} ${x - 6} ${y}H${x + 6}Q${x + 19} ${y + 1} ${x + 21} ${y + 12}V297Z`, robe, 2.6) +
        line(`M${x} ${y + 6}V294`, 1.4) +
        head
      );
    })
    .join('');

/** Every raised slip is a vote; the mayor holds two. Above six voters they stand as a crowd. */
function Voters({ art, people, verdict, facing }: { art: StoryScene; people: StoryPerson[]; verdict: Verdict; facing: 'sides' | 'right' | 'bottom' }) {
  const voters = art.voters ?? [];
  if (!voters.length) return <Raw m={crowdBacks(verdict)} />;
  const mood: Mood = verdict === 'wolf' ? 'kind' : verdict === 'tanner' ? 'scared' : 'angry';
  // After a wrong one, somebody cannot look.
  const mourner = verdict === 'wrong' && voters.length > 1 ? voters.find((v) => v !== art.mayor) : undefined;

  if (voters.length > 6 || facing === 'bottom') {
    const rows = voters.length > 8 ? 2 : 1;
    const cols = Math.ceil(voters.length / rows);
    const step = Math.min(voters.length > 6 ? 42 : 58, 368 / Math.max(1, cols));
    const size = rows === 2 || step < 40 ? 0.36 : 0.46;
    const slipAt = (x: number, y: number) => `<g transform="translate(${x} ${y}) scale(.7)">${slip([0, 0])}</g>`;
    return (
      <>
        {voters.map((seat, i) => {
          const row = Math.floor(i / cols);
          const inRow = Math.min(cols, voters.length - row * cols);
          const x = 200 - (step * (inRow - 1)) / 2 + (i % cols) * step;
          const y = (rows === 2 ? 246 : 268) + row * 28;
          const sad = seat === mourner;
          const slips = seat === art.mayor ? [-size * 40, size * 40] : [size * 40];
          return (
            <g key={seat}>
              <g transform={`translate(${x} ${y + (sad ? 5 : 0)}) rotate(${sad ? 16 : 0}) scale(${size})`}>
                <Bust p={people[seat]} seat={seat} mood={sad ? 'sad' : mood} />
              </g>
              {/* A bowed head still raises its slip: the raised slips are the vote count. */}
              <Raw m={slips.map((dx) => slipAt(x + dx, y - 6)).join('')} />
            </g>
          );
        })}
      </>
    );
  }

  const half = Math.ceil(voters.length / 2);
  return (
    <>
      {voters.map((seat, i) => {
        const left = facing === 'right' || i < half;
        const x = facing === 'right' ? 356 - (voters.length - 1 - i) * 36 : left ? 42 + i * 37 : 358 - (i - half) * 37;
        const sad = seat === mourner;
        const both = seat === art.mayor;
        // The bowed one raises the outer hand, or the neighbour would hide the slip.
        const inner = left !== sad;
        return (
          <Figure
            key={seat}
            p={people[seat]}
            seat={seat}
            x={x}
            y={288 - (i % 2) * (facing === 'right' ? 10 : 14)}
            s={facing === 'right' ? 0.46 : 0.45}
            tilt={sad ? 14 : 0}
            arms={both ? ['up', 'up'] : inner ? ['down', 'up'] : ['up', 'down']}
            holds={both ? [slip, slip] : inner ? [undefined, slip] : [slip, undefined]}
            mood={sad ? 'sad' : mood}
            gaze={left ? 1 : -1}
            tag={false}
          />
        );
      })}
    </>
  );
}

/** The marionette: strings to both hands and the head, legs loose. */
function Puppet({ art, people, verdict, x, y, s, tilt, cross }: { art: StoryScene; people: StoryPerson[]; verdict: Verdict; x: number; y: number; s: number; tilt: number; cross: Pt }) {
  const to = art.to!;
  const p = people[to];
  const top = HAT_TOP[puppetCosmetics(to, p).hat] ?? -40;
  const ends: Array<[Pt, Pt]> = [
    [[cross[0] - 38, cross[1]], spotTilt(x, y, s, tilt, handAt(-1, A.out))],
    [[cross[0] + 38, cross[1]], spotTilt(x, y, s, tilt, handAt(1, A.out))],
    [[cross[0], cross[1] + 12], spotTilt(x, y, s, tilt, [0, top + 2])],
  ];
  return (
    <>
      <Figure p={p} seat={to} x={x} y={y} s={s} tilt={tilt} arms={['out', 'out']} dead={verdict !== 'tanner'} mood={verdict === 'tanner' ? 'smug' : 'dead'} dangle tag={false} />
      <Raw
        m={
          ends.map(([a, b]) => line(`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, 1.8)).join('') +
          ends.slice(0, 2).map(([, b]) => `<circle cx="${b[0]}" cy="${b[1]}" r="${9 * s}" fill="none" stroke="${SON}" stroke-width="3"/>`).join('') +
          band(`M${cross[0] - 42} ${cross[1]}h84`, WOOD, 7) +
          band(`M${cross[0]} ${cross[1] - 12}v26`, WOOD, 6)
        }
      />
    </>
  );
}

export function Hanging({ art, people }: { art: StoryScene; people: StoryPerson[] }) {
  const to = art.to;
  if (to === undefined || to < 0 || !people[to]) return null;
  const verdict: Verdict = art.roles[to] === 'tanner' ? 'tanner' : art.wolf ? 'wolf' : 'wrong';
  const tag = (x: number, y: number) => <NameTag x={x} y={y} name={people[to].name} role={art.roles[to]} fit={96} />;
  const shared = { art, people, verdict };
  const flowers = verdict === 'wrong' ? <Raw m={BLOSSOMS} /> : null;
  const crowd = (art.voters?.length ?? 0) > 6;

  if (art.climax) {
    // Two rows of voters reach higher, so the puppet is hoisted a little further.
    const [y, s] = (art.voters?.length ?? 0) > 8 ? [188, 0.92] : [200, 1];
    return (
      <>
        <Raw m={backdrop('gold', { sun: false, clouds: false }) + wall(46, 308) + wolfShadow(152, 160, 1.34)} />
        <Puppet {...shared} x={214} y={y} s={s} tilt={7} cross={[214, 22]} />
        <Voters {...shared} facing="bottom" />
        {tag(214, y + 18)}
      </>
    );
  }
  switch (art.variant) {
    case 1: // seen from below: the strings run up into the sky
      return (
        <>
          <Raw
            m={
              backdrop('day', { sun: false, clouds: false, ground: false }) +
              rays(200, 30, 60, 26, '#e7c479', 60, 190, 14) +
              (verdict === 'wolf' ? wolfShadow(150, 150, 0.92) : '')
            }
          />
          {flowers}
          <Puppet {...shared} x={200} y={212} s={1} tilt={-5} cross={[200, 26]} />
          <Voters {...shared} facing="bottom" />
          {tag(344, 140)}
        </>
      );
    case 2: // a low sun and a long shadow
      return (
        <>
          <Raw
            m={
              backdrop('gold', { sun: false, clouds: false }) +
              wall(196, 188) +
              circle(38, 190, 26, SON, 3) +
              rays(38, 190, 30, 16, SON, 8, 22, 4) +
              (verdict === 'wolf' ? wolfShadow(292, 164, 0.8) : longShadow(268))
            }
          />
          {flowers}
          <Puppet {...shared} x={138} y={214} s={0.9} tilt={8} cross={[138, 40]} />
          <Voters {...shared} facing={crowd ? 'bottom' : 'right'} />
          {tag(crowd ? 320 : 140, crowd ? 128 : 250)}
        </>
      );
    default: // from among the villagers
      return (
        <>
          <Raw
            m={
              backdrop('day', { sun: false }) +
              (verdict === 'wolf' ? wall(74, 252) + wolfShadow(166, 160, 0.98) : banyan(52, 250, 0.95) + roof(276, 198, 100)) +
              part('M120 236H280L292 260H108Z', '#c8975a', 3) +
              fill(lens(128, 246, 144, 0, 2.4), INK)
            }
          />
          {flowers}
          <Puppet {...shared} x={200} y={212} s={0.9} tilt={6} cross={[200, 42]} />
          <Voters {...shared} facing="sides" />
          {tag(crowd ? 332 : 200, crowd ? 150 : 240)}
        </>
      );
  }
}

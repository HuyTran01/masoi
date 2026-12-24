// The last print is the one players send to friends: winners big and in the middle, those who lived in full
// colour, those who did not as pale spirits at the sides, each name at their own feet.
import React from 'react';
import { band, circle, fill, HOE, lens, line, shape, SON } from '../art/kit.ts';
import { puppetCosmetics } from '../village3d/puppet/puppetSpec';
import type { StoryScene } from '../../game/matchStory';
import type { Language } from '../../types/game';
import { backdrop, bamboo, banyan, drum, Figure, handAt, HOWL, A, NameTag, Raw, roof, slip, spot, type StoryPerson } from './puppet';
import { crowdBacks, HAT_TOP } from './lynch';

const petals = (spots: number[][], col: string) => fill(spots.map(([x, y, a]) => lens(x, y, 14, a, 5)).join(''), col);
const PETALS = [[24, 84, 30], [62, 118, 150], [104, 74, 100], [136, 100, 40], [262, 96, 130], [298, 72, 60], [338, 120, 20], [376, 88, 110], [44, 160, 80], [356, 168, 140], [190, 76, 10], [222, 104, 160]];

export function Winners({ art, seats, people, lang }: { art: StoryScene; seats: number[]; people: StoryPerson[]; lang: Language }) {
  const wolves = art.scene === 'end_werewolves';
  const winners = seats.filter((s) => people[s]);
  const lived = winners.filter((s) => people[s].alive !== false);
  const front = (lived.length ? lived : winners).slice(0, 6);
  const n = front.length;
  // From three winners up, their name rows take the whole width: only the two upper spirits stay. With the wolves,
  // two at most: the beast has the right half of the sky and the count below needs the left.
  const fallen = lived.length ? winners.filter((s) => people[s].alive === false) : [];
  const back = fallen.slice(0, n > 2 || wolves ? 2 : 4);
  const more = winners.length - n - back.length;

  const [x0, x1] = back.length ? [96, 304] : [20, 380];
  let slot = (x1 - x0) / Math.max(1, n);
  // The wolves leave the upper half to the howling beast.
  const s = Math.max(0.46, Math.min(wolves ? 0.66 : 1.06, slot / 96));
  // A small pack stands at the two sides of the roof, so the door and the beast stay clear.
  const spread = wolves && n === 2;
  // Crowded names alternate between two rows, both inside the frame.
  const tight = !spread && n > 1 && slot < 116;
  let left = x0;
  if (tight && n > 2) {
    // Neighbours in a row are two places apart and the outer tags must not be pushed inwards onto them.
    slot = 380 / (n + 1);
    left = 10 + slot / 2;
  }
  const at = (i: number) => (spread ? [72, 328][i] : left + slot * (i + 0.5));
  const feet = tight ? 236 : wolves ? 252 : 240;
  const room = Math.min(124, (tight ? 2 : 1) * slot - 4) - 12;
  // From three winners up the spirits hang higher and the winners stand a little smaller, so that the spirits'
  // names do not cover a winner's hat.
  const high = n > 2 && back.length > 0;
  const size = high ? Math.min(s, 0.52) : s;
  const side = high ? [[46, 124], [354, 124]] : [[46, 150], [354, 150], [46, 240], [354, 240]];

  return (
    <>
      <Raw
        m={
          wolves
            ? backdrop('night', { moon: false }) + circle(274, 100, 92, '#c4331d', 3) + circle(268, 94, 70, '#e2552c') + roof(128, 184, 184) + bamboo(374, 252, 120) + bamboo(26, 252, 130)
            : backdrop('gold', { sun: false, clouds: false }) + banyan(30, 254, 0.8) + banyan(370, 254, 0.8) + (back.length ? '' : drum(40, 214, 0.55) + drum(360, 214, 0.55)) + petals(PETALS, SON)
        }
      />
      {wolves && <Raw m={`<g transform="translate(232 200) scale(.84)">${HOWL}</g>`} />}
      <g opacity={0.5}>
        {back.map((seat, i) => (
          <Figure key={seat} p={people[seat]} seat={seat} x={side[i][0]} y={side[i][1]} s={high ? 0.38 : 0.44} pose="up" dead mood="kind" tag={false} />
        ))}
      </g>
      {front.map((seat, i) => (
        <Figure
          key={seat}
          p={people[seat]}
          seat={seat}
          x={at(i)}
          y={feet}
          s={size}
          tilt={i % 2 ? 4 : -4}
          pose={wolves ? (i % 2 ? 'up' : 'down') : 'cheer'}
          mood={wolves ? 'smug' : 'kind'}
          wolf={wolves}
          tag={false}
        />
      ))}
      {/* Every name after every figure, so no puppet covers a neighbour's name. */}
      {front.map((seat, i) => (
        <NameTag key={seat} x={at(i)} y={feet + 4 + (tight && i % 2 ? 25 : 0)} name={people[seat].name} max={Math.min(18, Math.max(8, Math.floor(room / 6.4)))} fit={room} />
      ))}
      {back.map((seat, i) => (
        <g key={seat} opacity={0.9}>
          <NameTag x={side[i][0]} y={side[i][1] + 2} name={people[seat].name} fit={56} max={10} />
        </g>
      ))}
      {/* Those there is no room to draw, in words (a bare "+8" reads as points won): in the sky under the banner,
          left of the howling head. */}
      {more > 0 && <NameTag x={wolves ? 145 : 200} y={70} fit={130} name={lang === 'en' ? `and ${more} more` : `và ${more} người nữa`} />}
    </>
  );
}

/** He got what he wanted: a grin, a crown on his own hat, the snapped strings still tied to his wrists. */
export function TannerWins({ art, seats, people }: { art: StoryScene; seats: number[]; people: StoryPerson[] }) {
  const hero = seats[0];
  const crowd = (art.voters ?? []).filter((s) => people[s]).slice(0, 6);
  if (hero === undefined || !people[hero]) return null;
  const [px, py, ps] = [200, 240, 1.02];
  const top = HAT_TOP[puppetCosmetics(hero, people[hero]).hat] ?? -40;
  const wrists = ([-1, 1] as const).map((k) => {
    const [hx, hy] = handAt(k, A.up);
    return [...spot(px, py, ps, hx, hy + 8), k] as const;
  });
  return (
    <>
      <Raw m={backdrop('gold', { sun: false, clouds: false }) + roof(20, 198, 96) + roof(284, 198, 96) + petals(PETALS, SON)} />
      {/* The village that did his bidding stands stunned, slips still in hand. */}
      {!crowd.length && <Raw m={crowdBacks('tanner')} />}
      {crowd.map((seat, i) => (
        <Figure key={seat} p={people[seat]} seat={seat} x={i < 3 ? 30 + i * 34 : 370 - (i - 3) * 34} y={286 - (i % 2) * 14} s={0.5} arms={i < 3 ? ['down', 'hold'] : ['hold', 'down']} holds={i < 3 ? [undefined, slip] : [slip, undefined]} mood="scared" gaze={i < 3 ? 1 : -1} tag={false} />
      ))}
      <Figure p={people[hero]} seat={hero} x={px} y={py} s={ps} pose="cheer" mood="smug" head={shape(`M-20 ${top + 9}l-5-25 13 10 12-18 12 18 13-10-5 25Z`, HOE) + circle(0, top - 1, 4, SON, 2)} tag={false} />
      {/* Ties still on his wrists, their snapped ends curling; the cross that hoisted him lies on the ground. */}
      <Raw
        m={
          wrists
            .map(([x, y, k]) => `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="${SON}" stroke-width="3.4"/>` + line(`M${x + k * 9} ${y}c${k * 22} 2 ${k * 24} 24 ${k * 8} 28c${-k * 12} 2 ${-k * 10}-14 ${k * 2}-10M${x + k * 6} ${y + 8}q${k * 12} 18 ${k * 2} 30`, 2))
            .join('') +
          `<g transform="translate(266 262) rotate(18)">${band('M-26 0H26', '#8a5a2a', 6)}${band('M0-10V12', '#8a5a2a', 5)}${line('M-24 2q-10 14 2 18M24 2q10 12-4 16M0 12q8 8-2 14', 2)}</g>`
        }
      />
      <NameTag x={200} y={244} name={people[hero].name} role={art.roles[hero]} />
    </>
  );
}

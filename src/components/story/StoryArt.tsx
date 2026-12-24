// The pictures of the story scroll, drawn like Dong Ho prints: shell paper, flat colour blocks, knife-cut black
// lines. One composition per kind of event, the night's other deeds in a strip underneath.
// ANTI-LEAK: only ever rendered at game_over.
import React from 'react';
import { emblemMarkup } from '../art/emblems.ts';
import { band, circle, fill, HOE, INK, IVORY, lens, line, OUT, part, rays, shape, SKIN, SON, type Pt } from '../art/kit.ts';
import type { StoryScene } from '../../game/matchStory';
import type { Language } from '../../types/game';
import { A, ART_H, ART_W, BODY_FONT, Bust, CLAWS, FINISH, FUR, Figure, LEAF, MIASMA, NameTag, Raw, TITLE_FONT, WOLF_SHADOW, WOOD, Wolf, at, backdrop, bamboo, banyan, burst, drum, gourdArt, handAt, heart, isBeast, lotus, moonDisc, robeColor, roof, shieldArt, skull, smoke, spotTilt, stele, thread, well, type FigureProps, type StoryPerson, CastNames, handSkin } from './puppet';
import { TannerWins, Winners } from './endings';
import { Hanging, crowdBacks } from './lynch';
import { Strip, STRIP_H } from './strip';

export type { StoryPerson } from './puppet';

/** Small shapes of the village under the eaves of the cover. */
const SLEEPERS = [[66, 0.8], [96, 1], [160, 0.9], [188, 0.72]]
  .map(([x, k]) => `<g transform="translate(${x} 262) scale(${k})">${circle(0, -34, 9, INK, 0)}${part('M-13 0L-8-24Q0-30 8-24L13 0Z', INK, 0)}${part('M-15-40L0-50L15-40Z', INK, 0)}</g>`)
  .join('');

// ---------------------------------------------------------------- compositions

function Composition({ art, people, seats, lang }: { art: StoryScene; people: StoryPerson[]; seats?: number[]; lang: Language }) {
  const { scene, to, by, roles } = art;
  const F = ({ seat, ...rest }: Omit<FigureProps, 'p' | 'seat' | 'role'> & { seat?: number }) =>
    seat === undefined || seat < 0 || !people[seat] ? null : <Figure p={people[seat]} seat={seat} role={roles[seat]} {...rest} />;
  const tagFor = (seat: number | undefined, x: number, y = 266, fit?: number) =>
    seat === undefined || !people[seat] ? null : <NameTag x={x} y={y} name={people[seat].name} role={roles[seat]} fit={fit} />;

  switch (scene) {
    case 'kill':
      return (
        <>
          <Raw m={backdrop('night', { moon: [280, 56], redMoon: true }) + roof(276, 198, 100, '#7a3f2a') + bamboo(28, 252, 140)} />
          <F seat={to} x={296} y={262} s={0.96} tilt={-4} pose="fall" mood="scared" gaze={-1} />
          <Wolf x={134} y={176} s={1.04} rot={8} />
          {/* The claws have landed. */}
          <Raw m={line('M262 180q20 20 34 46M276 172q20 20 34 46M290 166q18 18 30 42', 5, '#c4331d')} />
        </>
      );
    case 'guard': {
      const shield = ([x, y]: Pt) => `<g transform="translate(${x - 14} ${y - 2}) scale(.72)">${shieldArt}</g>`;
      const self = by === to;
      return (
        <>
          <Raw m={backdrop('night', { moon: [280, 52] }) + banyan(350, 254, 0.9)} />
          {!self && <F seat={to} x={340} y={252} s={0.8} mood="scared" gaze={-1} tag={false} />}
          <F seat={by} x={236} y={262} s={1.14} pose="outL" holds={[shield, undefined]} mood="angry" gaze={-1} tag={false} />
          <Wolf x={76} y={170} s={0.68} rot={8} />
          <Raw m={burst(138, 160, 8)} />
          {tagFor(by, self ? 240 : 206, 266, 92)}
          {!self && tagFor(to, 340, 266, 66)}
        </>
      );
    }
    case 'heal': {
      const healing = fill([[222, 120, 80], [232, 132, 70], [176, 126, 110], [166, 140, 100]].map(([x, y, a]) => lens(x, y, 14, a, 6)).join(''), '#4f9a72');
      const gourd = ([x, y]: Pt) => `<g transform="translate(${x + 8} ${y - 2}) rotate(112) scale(.62) translate(0 30)">${gourdArt('#d8301f', '#ffb59a')}</g>`;
      // She saved herself: one puppet, clawed, the gourd in her hand.
      if (by === to) {
        const held = ([x, y]: Pt) => `<g transform="translate(${x + 6} ${y + 6}) rotate(18) scale(.46)">${gourdArt('#d8301f', '#ffb59a')}</g>`;
        return (
          <>
            <Raw m={backdrop('night', { moon: [318, 50] }) + bamboo(30, 252, 150) + roof(250, 164, 112, '#7a3f2a') + rays(200, 150, 70, 22, HOE, 14, 30, 5)} />
            <F seat={to} x={200} y={260} s={1.3} arms={['down', 'hold']} holds={[undefined, held]} mood="scared" tag={false} />
            <Raw m={`<g transform="translate(178 208)">${CLAWS}</g>` + healing} />
            {tagFor(to, 200)}
          </>
        );
      }
      // She pours; the one she saves lies flat under the quilt, clawed and still frightened.
      const quilt = to !== undefined && people[to] ? robeColor(people[to], to) : WOOD;
      return (
        <>
          <Raw m={backdrop('night', { moon: [318, 50] }) + bamboo(30, 252, 150) + roof(250, 164, 112, '#7a3f2a')} />
          <Raw m={part('M126 224H384v14H126Z', '#c8975a', 3) + part('M140 238h12v20h-12ZM356 238h12v20h-12Z', WOOD, 3) + line('M134 231h242M180 224v14M240 224v14M300 224v14', 1.6) + part('M352 224q-4-22 16-22t16 22Z', IVORY, 2.6)} />
          <F seat={by} x={90} y={262} s={1.1} arms={['down', 'out']} holds={[undefined, gourd]} mood="kind" gaze={1} tag={false} />
          {to !== undefined && people[to] && (
            <g transform="translate(330 202) rotate(90) scale(.78)">
              <Bust p={people[to]} seat={to} mood="scared" />
            </g>
          )}
          <Raw m={shape('M166 224C168 190 200 180 240 182C272 184 294 178 306 196V224Z', quilt) + part('M166 224l-4-30q12-6 18 2l2 14Z', WOOD, 2.4) + line('M296 190q-10 14-6 34', 3) + `<g transform="translate(236 204) scale(.95)">${CLAWS}</g>` + healing} />
          {tagFor(by, 84)}
          {tagFor(to, 300)}
        </>
      );
    }
    case 'turn': {
      const claw = ([x, y]: Pt, k: 1 | -1) => [-7, 0, 7].map((d) => part(`M${x + d - 3} ${y - 6}q${k * 2}-13 ${k * 10}-16q${-k * 2} 9 ${-k * 4} 17Z`, IVORY, 1.6)).join('');
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 62], redMoon: true }) + bamboo(362, 252, 130)} />
          {/* The shadow behind is already a wolf, howling. */}
          <Raw m={`<g transform="${at(112, 180, 0.98, -36)}">${WOLF_SHADOW}</g>`} />
          <Raw m={shape('M248 232C298 236 318 196 304 164C340 186 342 250 296 260C274 266 256 258 248 250Z', FUR)} />
          <F seat={to} x={212} y={262} s={1.12} pose="cheer" mood="angry" holds={[(h) => claw(h, -1), (h) => claw(h, 1)]} wolf />
        </>
      );
    }
    case 'elder': {
      const staff = ([x, y]: Pt) => band(`M${x - 6} ${y - 66}L${x + 6} 99`, WOOD, 9) + circle(x - 7, y - 72, 10, HOE, 3);
      const [hx, hy] = spotTilt(272, 262, 1.14, 0, handAt(-1, A.out));
      return (
        <>
          <Raw m={backdrop('night', { moon: [190, 52] }) + banyan(44, 254, 0.95) + bamboo(362, 252, 100)} />
          <F seat={to} x={272} y={262} s={1.14} pose="outL" holds={[staff, undefined]} mood="angry" gaze={-1} />
          {/* The jaws meet his staff instead of him. */}
          <Wolf x={hx - 84} y={hy + 6} s={0.8} />
          <Raw m={burst(hx - 2, hy - 30, 8)} />
          {/* Two lives: one cracked, one whole. */}
          <Raw m={heart(312, 74, 0.95) + heart(356, 80, 0.95, '#b9b0a0') + line('M358 62l-7 14 10 7-6 14', 3.4)} />
        </>
      );
    }
    case 'poison': {
      // Close up: the face that drank it fills the sheet.
      const gourd = ([x, y]: Pt) => `<g transform="translate(${x + 4} ${y - 8}) rotate(78) scale(.62) translate(0 30)">${gourdArt('#1d1820', '#8d7f98')}</g>`;
      const [hx, hy] = spotTilt(78, 262, 0.92, 0, handAt(1, A.pour));
      return (
        <>
          <Raw m={backdrop('night', { moon: false, ground: false }) + circle(262, 168, 96, MIASMA, 3) + circle(262, 168, 80, '#a98fb8', 2) + smoke(356, 236, 1.2, '#5d4a6e') + smoke(176, 110, 0.9, '#5d4a6e') + skull(350, 98, 1.3)} />
          {to !== undefined && people[to] && (
            <g transform="translate(262 196) scale(1.9) translate(-50 -62)">
              <g transform="translate(50 62)">
                <Bust p={people[to]} seat={to} mood="scared" gaze={-1} dead />
              </g>
            </g>
          )}
          <F seat={by} x={78} y={262} s={0.92} arms={['down', 'pour']} holds={[undefined, gourd]} mood="angry" gaze={1} tag={false} />
          <Raw m={[[0.25, 4], [0.45, 5], [0.65, 6], [0.85, 7]].map(([t, r]) => circle(hx + 24 + (240 - hx - 24) * t, hy + 4 + (214 - hy - 4) * t - Math.sin(t * Math.PI) * 22, r, MIASMA, 2.4)).join('')} />
          {tagFor(by, 82)}
          {tagFor(to, 268)}
        </>
      );
    }
    case 'shot': {
      // Diagonal: from the ground he fires up at the one on the roof.
      const [hx, hy] = spotTilt(92, 264, 1, 0, handAt(1, A.aim));
      const aim = (Math.atan2(170 - hy, 318 - hx) * 180) / Math.PI;
      const gun = ([x, y]: Pt) =>
        `<g transform="translate(${x} ${y}) rotate(${aim})">` +
        shape('M-40 4L-50 28Q-28 28-12 12L8 10V-2L-16-4Q-30-2-40 4Z', '#6a3f18') +
        part('M2-3H62V7H2Z', '#4a4450', 3) +
        part('M58-6H68V10H58Z', HOE, 2.4) +
        '</g>';
      const k = (aim * Math.PI) / 180;
      return (
        <>
          <Raw m={backdrop('night', { moon: [348, 50], redMoon: true }) + roof(240, 184, 130, '#7a3f2a')} />
          <F seat={to} x={300} y={200} s={0.78} tilt={28} pose="fall" dead mood="scared" gaze={-1} tag={false} />
          <F seat={by} x={92} y={264} s={1} arms={['brace', 'aim']} holds={[undefined, gun]} dead mood="angry" gaze={1} tag={false} />
          <Raw
            m={
              burst(hx + Math.cos(k) * 82, hy + Math.sin(k) * 82, 9, SON) +
              line(`M${hx + Math.cos(k) * 102} ${hy + Math.sin(k) * 102}L${hx + Math.cos(k) * 150} ${hy + Math.sin(k) * 150}`, 4) +
              burst(320, 170, 8)
            }
          />
          {tagFor(by, 96)}
          {tagFor(to, 310)}
        </>
      );
    }
    case 'grief': {
      // Side by side, the red thread still tied wrist to wrist.
      return (
        <>
          <Raw m={(art.night ? backdrop('night', { moon: [330, 52] }) : backdrop('day', { sun: [330, 52] })) + banyan(56, 254, 0.95) + lotus(356, 278, 0.8)} />
          <Raw m={part('M92 214H290L300 262H82Z', '#c8975a', 3) + line('M96 226h190M94 244h196', 1.4)} />
          <F seat={by} x={276} y={172} s={0.96} tilt={-90} dead tag={false} />
          <F seat={to} x={276} y={244} s={0.96} tilt={-90} dead tag={false} />
          <Raw m={thread('M247 201C262 206 236 210 247 215') + `<ellipse cx="248" cy="201" rx="9" ry="6" fill="none" stroke="${SON}" stroke-width="3.4"/><ellipse cx="248" cy="215" rx="9" ry="6" fill="none" stroke="${SON}" stroke-width="3.4"/>` + heart(210, 80, 1.25) + line('M212 62l-8 16 12 8-8 18', 4, IVORY)} />
          {tagFor(by, 336, 160)}
          {tagFor(to, 336, 234)}
        </>
      );
    }
    case 'cupid':
      return (
        <>
          <Raw m={(art.night ? backdrop('night', { moon: [330, 52] }) : backdrop('gold', { sun: false })) + banyan(36, 254, 0.8) + banyan(366, 254, 0.8) + circle(200, 92, 52, '#f9e6a8', 3) + lotus(200, 262, 1.1)} />
          <F seat={to} x={110} y={262} s={1.04} pose="out" gaze={1} />
          <F seat={by} x={290} y={262} s={1.04} pose="outL" gaze={-1} />
          <Raw m={thread('M185 200C194 226 206 226 215 200') + heart(200, 96, 1.6) + band('M128 122L262 70', WOOD, 4) + part('M280 63L254 64L263 84Z', INK, 2) + part('M128 122l-22-4 14 12ZM128 122l-14 18 20-6ZM142 117l-20-8 12 13Z', SON, 1.6)} />
        </>
      );
    case 'seer':
      return (
        <>
          <Raw m={backdrop('night', { moon: [170, 46] }) + bamboo(30, 252, 140) + rays(286, 128, 76, 30, '#8c7fd0', 14, 30, 4) + circle(286, 128, 70, '#e8e0f2', 3)} />
          {to !== undefined && people[to] && (
            <>
              <g transform="translate(286 146) scale(1.02)">
                <Bust p={people[to]} seat={to} mood={art.wolf ? 'angry' : 'kind'} gaze={-1} wolf={art.wolf} />
              </g>
              {/* Red wolf eyes in the glass, or a lotus. */}
              <Raw
                m={
                  art.wolf
                    ? [-1, 1].map((k) => shape(`M${286 + k * 8} 84Q${286 + k * 24} 62 ${286 + k * 46} 72Q${286 + k * 34} 94 ${286 + k * 8} 84Z`, '#e2331d') + fill(lens(286 + k * 26, 78, 14, 90, 3), INK)).join('')
                    : lotus(286, 190, 1.15)
                }
              />
              {tagFor(to, 300)}
            </>
          )}
          <F
            seat={by}
            x={104}
            y={262}
            s={1.12}
            pose="hold"
            gaze={1}
            tag={false}
            holds={[
              undefined,
              () => `<g transform="translate(0 46)"><ellipse rx="36" ry="15" fill="#c98a24" stroke-width="${OUT}"/>${part('M-24 0Q0-16 24 0Q0 16-24 0Z', IVORY, 2.4)}${circle(3, 0, 6.4, HOE, 2)}${circle(4, 0, 3.2, INK)}</g>`,
            ]}
          />
          <Raw m={line('M148 190Q180 150 212 138M150 208Q196 188 220 164', 2.6, '#6d62b8')} />
          {tagFor(by, 96)}
        </>
      );
    case 'heir': {
      const role = to === undefined ? undefined : roles[to];
      return (
        <>
          <Raw m={backdrop(art.night ? 'night' : 'day', art.night ? { moon: [330, 52] } : { sun: false }) + rays(200, 192, 46, 22, HOE, 16, 34, 5) + well(200, 120, 0.8) + banyan(372, 254, 0.7)} />
          <F seat={to} x={88} y={256} s={1} pose="out" dead gaze={1} />
          <F seat={by} x={312} y={262} s={1.06} pose="outL" gaze={-1} />
          {/* The mark of the role passes from the fallen one into living hands. */}
          {role && (
            <>
              <Raw m={circle(200, 196, 38, IVORY, 4) + [161, 239].map((x, i) => circle(x, 198 + i, 8.5, by === undefined ? SKIN : handSkin(by), 2.6)).join('')} />
              <g transform="translate(174 170) scale(1.3)" dangerouslySetInnerHTML={{ __html: emblemMarkup(role) }} />
              <Raw m={line('M148 140q52-44 104 0', 6, SON) + fill('M264 150l-24-4 14-18Z', SON)} />
            </>
          )}
        </>
      );
    }
    case 'lynch':
      return <Hanging art={art} people={people} />;
    case 'spared':
      return (
        <>
          <Raw
            m={
              backdrop('day', { sun: [338, 56] }) +
              roof(20, 203, 90) +
              roof(290, 203, 90) +
              // a level balance: neither side outweighs the other
              band('M200 92V250', WOOD, 9) +
              part('M168 246h64l10 14h-84Z', WOOD, 3) +
              band('M136 108H264', WOOD, 7) +
              circle(200, 92, 10, HOE, 3) +
              [136, 264].map((x) => line(`M${x} 110L${x - 26} 158M${x} 110L${x + 26} 158`, 2) + [-16, 0, 16].map((d) => circle(x + d, 151, 8, SON, 2.4)).join('') + shape(`M${x - 34} 158h68q-6 22-34 22t-34-22Z`, HOE)).join('')
            }
          />
          <F seat={to} x={60} y={262} s={0.82} mood="scared" gaze={1} />
          <F seat={by} x={340} y={262} s={0.82} mood="scared" gaze={-1} />
          {/* Nobody to weigh (a table that records no ballots): the village stands by. */}
          {to === undefined && <Raw m={crowdBacks('tanner')} />}
        </>
      );
    case 'quiet':
      return (
        <>
          <Raw
            m={
              backdrop('night', { moon: [200, 56] }) +
              banyan(62, 254, 1) +
              roof(188, 160, 168, '#7a3f2a') +
              well(146, 258, 0.8) +
              bamboo(366, 256, 120) +
              // the village cat asleep on the big roof
              `<g transform="translate(0 11)">${part('M246 150q-2-26 26-26t30 26ZM252 132l-4-18 14 10ZM272 126l12-12 2 18Z', HOE, 3)}${line('M256 138q5 4 10 0M276 138q5 4 10 0M302 148q22-2 14-22', 2.4)}${part('M254 146h14v6h-14ZM280 146h14v6h-14Z', HOE, 2.4)}</g>` +
              line('M300 104h12l-12 14h12M322 76h16l-16 18h16', 3)
            }
          />
        </>
      );
    case 'opening':
      return (
        <>
          <Raw m={backdrop('night', { moon: [284, 84], redMoon: true }) + circle(284, 84, 58, '#c4331d', 3) + circle(280, 80, 42, '#e2552c') + roof(36, 164, 188) + bamboo(350, 260, 150) + drum(304, 228, 0.55) + SLEEPERS} />
          <Wolf x={126} y={124} s={0.62} rot={-10} />
        </>
      );
    // A death with no deed: their stone under the moon.
    case 'fell':
      return <Composition art={{ ...art, scene: 'memorial' }} people={people} seats={to === undefined ? [] : [to]} lang={lang} />;
    case 'cast':
    case 'memorial': {
      const list = seats ?? [];
      const night = scene === 'memorial';
      const cols = Math.max(2, Math.min(5, Math.ceil(Math.sqrt(list.length * 1.6))));
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const cw = 372 / cols;
      const ch = Math.min(120, 236 / rows);
      // Room under each face for the name, and on the roll call for the role as well.
      const crowd = list.length > 12;
      const tagH = crowd ? 6 : night ? 22 : 38;
      // Face height in portrait units, hats included (a stele is taller).
      const tall = night ? 114 : 102;
      const lift = night ? 62 : 66;
      const s = Math.max(0.3, Math.min(1, (ch - tagH - 2) / tall, cw / 90));
      return (
        <>
          <Raw m={backdrop(night ? 'night' : 'gold', { ground: night && list.length <= 4, moon: false, sun: false, clouds: false }) + (night && list.length <= 4 ? banyan(36, 254, 0.8) + bamboo(362, 254, 110) : '') + (list.length ? '' : moonDisc(200, 120, 46) + roof(110, 170, 180))} />
          {list.map((seat, i) => {
            const row = Math.floor(i / cols);
            const inRow = Math.min(cols, list.length - row * cols);
            const x = 200 - (cw * (inRow - 1)) / 2 + (i % cols) * cw;
            const y = 52 + row * ch + (236 - rows * ch) / 2;
            const p = people[seat];
            return (
              <g key={seat}>
                <g transform={`translate(${x} ${y + lift * s}) scale(${s})`}>
                  {night && <Raw m={stele} />}
                  <Bust p={p} seat={seat} mood={night ? 'dead' : isBeast(roles[seat]) ? 'angry' : 'kind'} dead={night} />
                  <g transform="translate(24 2) scale(.66)" dangerouslySetInnerHTML={{ __html: emblemMarkup(roles[seat]) }} />
                </g>
                {crowd ? (
                  // The seat number: the caption lists who sat there.
                  <g transform={`translate(${x - 22} ${y + (lift - 6) * s + 8})`}>
                    <circle r={11} fill={IVORY} stroke={INK} strokeWidth={2} />
                    <text y={5} textAnchor="middle" fontFamily={BODY_FONT} fontWeight={700} fontSize={14} fill={INK} stroke="none">{seat + 1}</text>
                  </g>
                ) : (
                  <NameTag x={x} y={y + ch - tagH - 1} name={p.name} max={Math.max(6, Math.floor((cw - 10) / 6.4))} fit={cw - 14} />
                )}
                {!night && !crowd && (
                  <text
                    x={x}
                    y={y + ch - 3}
                    textAnchor="middle"
                    fontFamily={BODY_FONT}
                    fontWeight={700}
                    fontSize={13}
                    fill={INK}
                    stroke="none"
                    textLength={p.roleName.replace(/\s*\(.*\)$/, '').length * 7.4 > cw - 4 ? cw - 4 : undefined}
                    lengthAdjust="spacingAndGlyphs"
                  >
                    {p.roleName.replace(/\s*\(.*\)$/, '')}
                  </text>
                )}
              </g>
            );
          })}
        </>
      );
    }
    case 'end_villagers':
    case 'end_werewolves':
      return <Winners art={art} seats={seats ?? []} people={people} lang={lang} />;
    case 'end_lovers': {
      const [a, b] = seats ?? [];
      return (
        <>
          <Raw m={backdrop('gold', { sun: false, ground: false }) + banyan(40, 236, 0.9) + bamboo(350, 236, 130)} />
          <F seat={a} x={146} y={232} s={0.95} tilt={5} gaze={1} tag={false} />
          <F seat={b} x={254} y={232} s={0.95} tilt={-5} gaze={-1} tag={false} />
          <Raw
            m={
              thread('M175 196C188 222 212 222 225 196') +
              heart(200, 106, 1.2) +
              shape('M58 208Q200 236 342 208Q316 258 200 260Q84 258 58 208Z', WOOD) +
              part('M0 244q50-14 100 0t100 0t100 0t100 0V300H0Z', '#4c7fa0', 3) +
              line('M40 270q20-8 40 0M180 278q20-8 40 0M300 268q20-8 40 0', 2.4, IVORY) +
              lotus(48, 252) +
              lotus(352, 256, 0.9)
            }
          />
          {tagFor(a, 120)}
          {tagFor(b, 280)}
        </>
      );
    }
    case 'end_tanner':
      return <TannerWins art={art} seats={seats ?? []} people={people} />;
    case 'end_quiet':
      // Nobody fell: the beast and the village still face each other over a drum nobody beats.
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 92] }) + roof(112, 157, 176, '#4a3a44') + banyan(40, 254, 0.8) + bamboo(372, 254, 110)} />
          <Wolf x={74} y={230} s={0.56} />
          <Raw m={drum(178, 232, 0.5)} />
          {(seats ?? []).slice(0, 4).map((seat, i) => (
            <F key={seat} seat={seat} x={242 + i * 40} y={264} s={0.6} gaze={-1} tag={false} />
          ))}
        </>
      );
    case 'end_draw':
      return (
        <>
          <Raw m={backdrop('night', { moon: [200, 92] }) + roof(112, 157, 176, '#4a3a44') + banyan(40, 254, 0.8) + fill('M284 254Q332 220 380 254Z', LEAF) + well(332, 232, 0.5)} />
          {/* Both sides down, neither standing: the beast on its back, the puppet on the ground, the drum broken between. */}
          <Wolf x={100} y={244} s={0.56} rot={178} />
          {seats?.[0] !== undefined && people[seats[0]] && <Figure p={people[seats[0]]} seat={seats[0]} x={364} y={269} s={0.66} tilt={-90} dead tag={false} />}
          <Raw m={drum(200, 240, 0.5) + line('M188 218l14 18-10 8 14 20', 3.4) + fill([[150, 110, 30], [176, 196, 140], [238, 180, 60], [260, 216, 200]].map(([x, y, a]) => lens(x, y, 18, a, 7)).join(''), '#c47d24')} />
        </>
      );
    default:
      return null;
  }
}

export function StoryArt({ art, extras, seats, people, title, label, lang = 'vi' }: { art: StoryScene; extras?: StoryScene[]; seats?: number[]; people: StoryPerson[]; title: string; label: string; lang?: Language }) {
  const verdict = art.scene.startsWith('end_');
  // The wolves' banner stands in the corner: the howling head needs the top of the print.
  const corner = art.scene === 'end_werewolves';
  // At size 30 an "Ắ" stands 32 units above the baseline and an "Ặ" hangs 5 below: the trim leaves 40 in between.
  // Titles without marks sit a little higher, so they stay optically centred.
  const size = verdict ? 30 : 19;
  const max = corner ? 212 : verdict ? 360 : 230;
  const natural = [...title].length * size * 0.56 + (verdict ? 36 : 24);
  const w = Math.min(max, natural);
  const h = verdict ? 50 : 32;
  const top = verdict ? 12 : 14;
  const baseline = !verdict ? 37 : /[^\x00-\x7F]/.test(title) ? 50.5 : 48;
  const x = verdict && !corner ? 200 - w / 2 : 15;
  return (
    <svg viewBox={`0 0 ${ART_W} ${ART_H + (extras?.length ? STRIP_H : 0)}`} data-story-art={art.scene} role="img" aria-label={label} className="block w-full h-auto">
      <CastNames.Provider value={people.map((p) => p.name)}>
      <g stroke={INK} strokeWidth={0} strokeLinecap="round" strokeLinejoin="round">
        <Composition art={art} people={people} seats={seats} lang={lang} />
        <Raw m={FINISH} />
        {extras?.length ? <Strip extras={extras} people={people} /> : null}
        <rect data-banner="" x={x} y={top} width={w} height={h} fill={SON} stroke={INK} strokeWidth={3} />
        <rect x={x + 4} y={top + 4} width={w - 8} height={h - 8} fill="none" stroke={verdict ? HOE : IVORY} strokeWidth={verdict ? 2 : 1.2} />
        <text x={x + w / 2} y={baseline} textAnchor="middle" fontFamily={TITLE_FONT} fontSize={size} fill={IVORY} stroke="none" textLength={natural > max ? w - 24 : undefined} lengthAdjust="spacingAndGlyphs">
          {title}
        </text>
      </g>
      </CastNames.Provider>
    </svg>
  );
}

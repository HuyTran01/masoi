/**
 * Woodcut portrait of the puppet sitting in a seat. Pure SVG (works without WebGL).
 * Usage: `<PlayerPortrait seat={index} avatar={player} alive={player.isAlive} size={40} />`
 * `seat` is the 0-based circle index. ANTI-LEAK: only `avatar.hat` / `avatar.cloakColor` are read.
 */
import React from 'react';
import {
  BRASS, BUILDS, DEAD_FACE, FACES, HAIRS, HEADS, HOE, INK, JADE, PAPER, SKINS, SON, WHITE,
  lacquer, mixHex, puppetCosmetics, puppetLook, type Profile, type PuppetCosmetics,
} from './village3d/puppet/puppetSpec';

export interface PlayerPortraitProps {
  seat: number;
  avatar?: PuppetCosmetics | null;
  alive?: boolean;
  size?: number;
  className?: string;
  /** Accessible name; leave empty when the player's name is printed next to the portrait. */
  title?: string;
  /** No paper tile behind: the head and shoulders alone, for a figure drawn into a larger picture. */
  bare?: boolean;
  /** Replaces the painted face (same coordinates as the head), e.g. to show what a scene feels like. */
  face?: React.ReactNode;
  /** Re-tints every colour, for a picture with its own palette. */
  tone?: (hex: string) => string;
}

/** Dead portraits are printed in one jade ink. */
/** A ghost keeps its own hair and robe colours, washed towards jade, so its seat stays recognisable. */
const ghostInk = (hex: string) => mixHex(hex, JADE, 0.3);

/** The seat's painted wood, lifted so ink features survive on dark wood. The story's hands use it too. */
export const portraitSkin = (seat: number) => mixHex(SKINS[puppetLook(seat).skin], WHITE, 0.18);

/** Mirrors a lathe profile into a closed front silhouette. SVG units are centimetres, y down. */
const silhouette = (p: Profile, dy: number) =>
  `M${[...p.map(([r, y]) => [r * 100, dy - y * 100]), ...[...p].reverse().map(([r, y]) => [-r * 100, dy - y * 100])]
    .map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('L')}Z`;

export const PlayerPortrait: React.FC<PlayerPortraitProps> = ({
  seat, avatar, alive = true, size = 48, className, title, bare, face: mood, tone,
}) => {
  const look = puppetLook(seat);
  const { hat, cloakColor } = puppetCosmetics(seat, avatar);
  const build = BUILDS[look.build];
  const headPath = silhouette(HEADS[look.head], 0);
  const crown = -Math.max(...HEADS[look.head].map(([, y]) => y)) * 100;
  const c = (hex: string) => {
    const tinted = tone ? tone(hex) : hex;
    return alive ? tinted : ghostInk(tinted);
  };
  const ink = c(INK);
  const cloak = c(lacquer(cloakColor));
  const skin = c(portraitSkin(seat));
  const shape = (d: string, fill: string, extra?: React.SVGProps<SVGPathElement>) => (
    <path d={d} fill={fill} stroke={ink} strokeWidth={2.6} strokeLinejoin="round" {...extra} />
  );
  // Below 56 px: heavier lines and no print offset, so the face survives.
  const small = size < 56;
  const face = alive ? FACES[look.face] : DEAD_FACE;
  const shoulder = build.armX * 100 + 4;
  const capsule = (x1: number, y1: number, x2: number, y2: number, r1: number, r2: number) => {
    const a = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 2;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    return `M${x1 + cos * r1} ${y1 + sin * r1}A${r1} ${r1} 0 0 1 ${x1 - cos * r1} ${y1 - sin * r1}L${x2 - cos * r2} ${y2 - sin * r2}A${r2} ${r2} 0 0 1 ${x2 + cos * r2} ${y2 + sin * r2}Z`;
  };
  const hair = (front: boolean) =>
    HAIRS[look.hair].map((h, i) => {
      // rings and crown rods sit in front of the head, everything else behind it
      const isFront = 'ring' in h || ('rod' in h && h.rod[0] === 0 && h.rod[1] > 0.2);
      if (isFront !== front) return null;
      const fill = c(h.color ?? INK);
      // In front of the face nothing hangs below the brows (the story scroll draws them high).
      const up = (y: number, r: number) => (front ? Math.min(y, -22 - r) : y);
      const d = 'ball' in h
        ? capsule(h.ball[0] * 100, -h.ball[1] * 100, h.ball[0] * 100, -h.ball[1] * 100 + 0.01, h.ball[2] * 100, h.ball[2] * 100)
        : 'ring' in h
        ? capsule(-h.ring[1] * 100, up(-h.ring[0] * 100, h.ring[2] * 100), h.ring[1] * 100, up(-h.ring[0] * 100, h.ring[2] * 100), h.ring[2] * 100, h.ring[2] * 100)
        : capsule(h.rod[0] * 100, up(-h.rod[1] * 100, h.rod[4] * 100), h.rod[2] * 100, -h.rod[3] * 100, h.rod[4] * 100, h.rod[5] * 100);
      return <path key={i} d={d} fill={fill} stroke={ink} strokeWidth="2" strokeLinejoin="round" />;
    });

  return (
    <svg
      width={size}
      height={size}
      viewBox="-50 -62 100 100"
      className={className}
      data-portrait-seat={seat}
      data-alive={alive}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {/* the head fills ~70% of the tile; hats and hair may break out of it */}
      {!bare && <rect x="-39" y="-40" width="78" height="77" rx="17" fill={c(PAPER)} stroke={ink} strokeWidth="3.4" />}
      {!small && <path d={headPath} fill={cloak} opacity="0.2" transform="translate(3 -2)" />}
      {shape(`M${-shoulder} 36Q${-shoulder} 22 -12 20H12Q${shoulder} 22 ${shoulder} 36Z`, cloak)}
      <path d="M-13 26Q0 36 13 26" fill="none" stroke={c(BRASS)} strokeWidth="3" />
      {hat === 'none' && hair(false)}

      {/* carved line: heavy on the shadow side, thin on the lit side */}
      <path d={headPath} fill={ink} transform="translate(2.4 1.8)" />
      {shape(headPath, skin)}

      {/* face: the same paths the 3D atlas paints, pixel space -> centimetres */}
      {mood ?? <g transform="translate(0 -4) scale(0.37 0.45) translate(0 -128)" strokeLinecap="round" strokeLinejoin="round">
        {face.map((m, i) => (
          <path
            key={i}
            d={m.d}
            fill={m.fill ? c(m.fill) : 'none'}
            stroke={m.stroke ? c(m.stroke) : 'none'}
            strokeWidth={m.width && Math.max(m.width * 1.15, small ? 8.5 : 0)}
            opacity={m.alpha}
          />
        ))}
      </g>}

      {hat === 'none' && (
        <>
          {/* The hairline covers the crown of every head shape: a gap above it read as bald. */}
          {look.hair !== 6 && <path d={`M-23 -20Q-22 ${crown - 5} 0 ${crown - 4}Q22 ${crown - 5} 23 -20Q9 -29 1 -28Q-10 -23 -23 -20Z`} fill={ink} />}
          {hair(true)}
        </>
      )}

      {hat === 'witch' && (
        <>
          {shape('M-26 6L-33 34L-25 36L-19 8ZM26 6L33 34L25 36L19 8Z', c(SON))}
          {shape('M-24 -19L-18 -58Q0 -64 18 -58L24 -19Q0 -28 -24 -19Z', c('#3A2352'))}
          {shape('M-24 -20Q0 -30 24 -20L23 -27Q0 -36 -23 -27Z', c(BRASS))}
          {shape('M0 -52L7 -43L0 -34L-7 -43Z', c(BRASS))}
        </>
      )}
      {hat === 'knight' && (
        <>
          {shape('M-24 -19Q-20 -40 0 -42Q20 -40 24 -19Z', c(SON))}
          {shape('M-35 -15Q0 -30 35 -15Q0 -20 -35 -15Z', c(HOE))}
          {shape('M-6 -47a6 6 0 1 0 12 0a6 6 0 1 0 -12 0Z', c(BRASS))}
        </>
      )}
      {hat === 'straw' && (
        <>
          {shape('M-48 -14L0 -46L48 -14Q0 -25 -48 -14Z', c('#E2C47A'))}
          <path d="M-36 -19Q0 -29 36 -19M-24 -27Q0 -34 24 -27M-13 -35Q0 -39 13 -35" fill="none" stroke={ink} strokeWidth="1.5" />
        </>
      )}
      {hat === 'antlers' && (
        <>
          {shape('M-19 -27Q-44 -25 -48 -55Q-36 -38 -20 -37ZM19 -27Q44 -25 48 -55Q36 -38 20 -37Z', c('#2A211C'))}
          {shape('M-25 -14Q0 -28 25 -14L23 -27Q0 -40 -23 -27Z', c(SON))}
          {shape('M0 -36L5 -29L0 -22L-5 -29Z', c(BRASS))}
        </>
      )}
      {hat === 'pirate' && (
        <>
          {shape('M-27 -18L-29 -34Q0 -46 29 -34L27 -18Q0 -28 -27 -18Z', c('#23304F'))}
          {shape('M-12 -31V-48Q0 -53 12 -48V-31Z', c('#23304F'))}
          {shape('M-27 -18Q0 -28 27 -18L28 -25Q0 -35 -28 -25Z', c(BRASS))}
          {shape('M0 -47L6 -40L0 -33L-6 -40Z', c(BRASS))}
          {shape('M20 -39Q40 -38 43 -18L34 -20Q31 -31 18 -33Z', c(SON))}
        </>
      )}
      {hat === 'crown' && (
        <>
          {shape('M-48 -36Q-38 -46 -24 -34Q-34 -26 -48 -36ZM48 -36Q38 -46 24 -34Q34 -26 48 -36Z', c(BRASS))}
          {shape('M-24 -19Q-24 -47 0 -50Q24 -47 24 -19Z', c('#7E1F18'))}
          {shape('M-25 -18Q0 -29 25 -18L25 -28Q0 -39 -25 -28Z', c(BRASS))}
          {shape('M0 -48L7 -39L0 -30L-7 -39Z', c(BRASS))}
        </>
      )}

      {!alive && !bare && <rect x="-39" y="-40" width="78" height="77" rx="17" fill={JADE} opacity="0.16" />}
    </svg>
  );
};

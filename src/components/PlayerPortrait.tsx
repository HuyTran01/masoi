/**
 * Woodcut portrait of the puppet sitting in a seat. Pure SVG (works without WebGL).
 * Usage: `<PlayerPortrait seat={index} avatar={player} alive={player.isAlive} size={40} />`
 * `seat` is the 0-based circle index. ANTI-LEAK: only `avatar.hat` / `avatar.cloakColor` are read.
 */
import React from 'react';
import {
  BRASS, BUILDS, DEAD_FACE, FACES, HEADS, HOE, INK, JADE, PAPER, SKINS, SON,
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
}

/** Dead portraits are printed in one jade ink. */
const ghostInk = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const lum = (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;
  return mixHex('#1F332E', '#DDF0E6', lum);
};

/** Mirrors a lathe profile into a closed front silhouette. SVG units are centimetres, y down. */
const silhouette = (p: Profile, dy: number) =>
  `M${[...p.map(([r, y]) => [r * 100, dy - y * 100]), ...[...p].reverse().map(([r, y]) => [-r * 100, dy - y * 100])]
    .map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
    .join('L')}Z`;

export const PlayerPortrait: React.FC<PlayerPortraitProps> = ({
  seat, avatar, alive = true, size = 48, className, title,
}) => {
  const look = puppetLook(seat);
  const { hat, cloakColor } = puppetCosmetics(seat, avatar);
  const build = BUILDS[look.build];
  const headPath = silhouette(HEADS[look.head], 0);
  const c = (hex: string) => (alive ? hex : ghostInk(hex));
  const ink = c(INK);
  const cloak = c(lacquer(cloakColor));
  const skin = c(SKINS[look.skin]);
  const shape = (d: string, fill: string, extra?: React.SVGProps<SVGPathElement>) => (
    <path d={d} fill={fill} stroke={ink} strokeWidth={2.6} strokeLinejoin="round" {...extra} />
  );
  const neckY = build.headY * 100;
  // Below 56 px: tighter crop, heavier lines, no print offset, so the face survives.
  const small = size < 56;
  const viewBox = small ? '-49 -67 98 98' : '-55 -72 110 110';
  const [x, y, w] = viewBox.split(' ').map(Number);
  const face = alive ? FACES[look.face] : DEAD_FACE;

  return (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      className={className}
      data-portrait-seat={seat}
      data-alive={alive}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect x={x} y={y} width={w} height={w} rx="20" fill={c(PAPER)} />
      {/* block-print offset */}
      {!small && <path d={headPath} fill={cloak} opacity="0.2" transform="translate(3 -2)" />}

      {look.hair === 3 && hat === 'none' && shape('M-27 -8Q-30 -32 0 -34Q30 -32 27 -8L29 20Q22 26 17 20L-4 34L-17 20Q-22 26 -29 20Z', ink)}

      {/* torso and collar */}
      {shape(silhouette(build.torso, neckY), cloak)}
      <path d={`M-9 ${neckY - 60}Q0 ${neckY - 46} 9 ${neckY - 60}M0 ${neckY - 50}V${neckY}`} fill="none" stroke={ink} strokeWidth="2.2" />
      <circle cx="0" cy={neckY - 40} r="2.6" fill={c(BRASS)} stroke={ink} strokeWidth="1" />

      {/* carved line: heavy on the shadow side, thin on the lit side */}
      <path d={headPath} fill={ink} transform="translate(2.4 1.8)" />
      {shape(headPath, skin)}

      {/* face: the same paths the 3D atlas paints, pixel space -> centimetres */}
      <g transform="translate(0 -4) scale(0.36 0.43) translate(0 -128)" strokeLinecap="round" strokeLinejoin="round">
        {face.map((m, i) => (
          <path
            key={i}
            d={m.d}
            fill={m.fill ? c(m.fill) : 'none'}
            stroke={m.stroke ? c(m.stroke) : 'none'}
            strokeWidth={m.width && m.width * (small ? 1.7 : 1.15)}
            opacity={m.alpha}
          />
        ))}
      </g>

      {hat === 'none' && look.hair === 0 && (
        <>
          <path d="M-22 -22Q0 -40 22 -22Q12 -27 0 -27Q-12 -27 -22 -22Z" fill={ink} />
          {shape('M-9 -37a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z', ink)}
          <path d="M-16 -33L15 -47" stroke={c(SON)} strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {hat === 'none' && look.hair === 1 && (
        <>
          {shape('M-25 -13Q-28 -34 0 -35Q28 -34 25 -13Q0 -25 -25 -13Z', c('#31456B'))}
          <path d="M-23 -20Q0 -32 23 -20M-18 -28Q0 -36 18 -28" fill="none" stroke={ink} strokeWidth="1.8" />
        </>
      )}
      {hat === 'none' && look.hair === 2 && (
        <>
          <path d="M-23 -19Q0 -40 23 -19Q10 -26 0 -26Q-10 -26 -23 -19Z" fill={ink} />
          {shape('M-6.5 -34a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0ZM-25 -23a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0ZM12 -23a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0Z', ink)}
          <path d="M0 -40v-6M-19 -29l-5 -4M19 -29l5 -4" stroke={c(SON)} strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {hat === 'none' && look.hair === 3 && <path d="M-25 -10Q-22 -34 0 -34Q22 -34 25 -10Q10 -26 2 -27Q-10 -18 -25 -10Z" fill={ink} />}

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

      {!alive && <rect x={x} y={y} width={w} height={w} rx="20" fill={JADE} opacity="0.16" />}
      <rect x={x + 2} y={y + 2} width={w - 4} height={w - 4} rx="18" fill="none" stroke={ink} strokeWidth="3.4" />
    </svg>
  );
};

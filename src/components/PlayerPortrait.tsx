/**
 * Woodcut portrait of the puppet sitting in a seat. Pure SVG (works without WebGL).
 * Usage: `<PlayerPortrait seat={index} avatar={player} alive={player.isAlive} size={40} />`
 * `seat` is the 0-based circle index. ANTI-LEAK: only `avatar.hat` / `avatar.cloakColor` are read.
 */
import React from 'react';
import {
  BRASS, BUILDS, DEAD_FACE, FACES, HEAD_PROFILE, HOE, INK, JADE, PAPER, SKINS, SON,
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
      {!small && <path d={silhouette(HEAD_PROFILE, 0)} fill={cloak} opacity="0.2" transform="translate(3 -2)" />}

      {look.hair === 3 && hat === 'none' && shape('M-27 -8Q-30 -32 0 -34Q30 -32 27 -8L29 20Q22 26 17 20L-4 34L-17 20Q-22 26 -29 20Z', ink)}

      {/* torso and collar */}
      {shape(silhouette(build.torso, neckY), cloak)}
      <path d={`M-9 ${neckY - 60}Q0 ${neckY - 46} 9 ${neckY - 60}M0 ${neckY - 50}V${neckY}`} fill="none" stroke={ink} strokeWidth="2.2" />
      <circle cx="0" cy={neckY - 40} r="2.6" fill={c(BRASS)} stroke={ink} strokeWidth="1" />

      {shape(silhouette(HEAD_PROFILE, 0), skin)}

      {/* face: the same paths the 3D atlas paints, pixel space -> centimetres */}
      <g transform="translate(0 -5) scale(0.31 0.375) translate(0 -128)" strokeLinecap="round" strokeLinejoin="round">
        {face.map((m, i) => (
          <path
            key={i}
            d={m.d}
            fill={m.fill ? c(m.fill) : 'none'}
            stroke={m.stroke ? c(m.stroke) : 'none'}
            strokeWidth={m.width && m.width * (small ? 1.6 : 1)}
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
          {shape('M-23 -21Q-14 -48 -2 -58Q6 -68 22 -62Q10 -58 12 -48Q18 -34 23 -21Z', c('#4A2D6E'))}
          {shape('M-21 -27Q0 -22 21 -27L23 -20Q0 -15 -23 -20Z', c(BRASS))}
          {shape('M-45 -20Q-24 -26 -8 -21Q14 -15 45 -23Q40 -13 4 -12Q-36 -12 -45 -20Z', c('#4A2D6E'))}
        </>
      )}
      {hat === 'knight' && (
        <>
          {shape('M-24 -19Q-20 -40 0 -42Q20 -40 24 -19Z', c(SON))}
          {shape('M-33 -15Q0 -30 33 -15Q0 -20 -33 -15Z', c(HOE))}
          {shape('M-5 -47a5 5 0 1 0 10 0a5 5 0 1 0 -10 0Z', c(BRASS))}
          <path d="M-20 -26Q0 -33 20 -26" fill="none" stroke={c(HOE)} strokeWidth="3" />
        </>
      )}
      {hat === 'straw' && (
        <>
          {shape('M-46 -14L0 -43L46 -14Q0 -24 -46 -14Z', c('#E2C47A'))}
          <path d="M-35 -18Q0 -27 35 -18M-24 -26Q0 -32 24 -26M-13 -33Q0 -36 13 -33" fill="none" stroke={ink} strokeWidth="1.3" />
        </>
      )}
      {hat === 'antlers' && (
        <>
          <path
            d="M-13 -27Q-22 -38 -30 -55M-21 -40L-35 -42M-27 -49L-20 -57M13 -27Q22 -38 30 -55M21 -40L35 -42M27 -49L20 -57"
            fill="none" stroke={c('#3A2A22')} strokeWidth="6" strokeLinecap="round"
          />
          {shape('M-23 -20Q0 -36 23 -20L22 -14Q0 -28 -22 -14Z', c('#3A2A22'))}
        </>
      )}
      {hat === 'pirate' && (
        <>
          {shape('M-44 -18Q-34 -30 -24 -30Q-14 -52 0 -50Q14 -52 24 -30Q34 -30 44 -18Q20 -23 0 -15Q-20 -23 -44 -18Z', c('#26221F'))}
          <path d="M-42 -19Q-20 -25 0 -17Q20 -25 42 -19" fill="none" stroke={c(HOE)} strokeWidth="3" />
          <circle cx="0" cy="-34" r="5" fill={c(HOE)} stroke={ink} strokeWidth="1.5" />
        </>
      )}
      {hat === 'crown' && (
        <>
          {shape('M-23 -18L-27 -42L-15 -31L-9 -47L0 -33L9 -47L15 -31L27 -42L23 -18Q0 -27 -23 -18Z', c(BRASS))}
          <circle cx="0" cy="-27" r="3.4" fill={c(SON)} stroke={ink} strokeWidth="1.2" />
        </>
      )}

      {!alive && <rect x={x} y={y} width={w} height={w} rx="20" fill={JADE} opacity="0.16" />}
      <rect x={x + 2} y={y + 2} width={w - 4} height={w - 4} rx="18" fill="none" stroke={ink} strokeWidth="3.4" />
    </svg>
  );
};

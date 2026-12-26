import { seatAngle } from '../game/fpvCamera';
import { resolveLightState } from './village3d/lightState';
import React, { useEffect, useState } from 'react';
import { Crown, Flame, Ghost, Volume2 } from 'lucide-react';
import { Language, Phase, Player } from '../types/game';
import { AGROU_BIOMES, AgrouMapBiome, CAMPFIRE_ABSTAIN_ID } from '../game/agrouMechanics';
import { ROLES } from '../game/roles';
import { UI_TEXT } from '../utils/i18n';
import { ScrollCue } from './ui/ScrollCue';

interface Village2DFallbackProps {
  players: Player[];
  userPlayerId: string;
  phase: Phase;
  lang: Language;
  isTitleScreen: boolean;
  isPlayerAwakeAtNight: boolean;
  selectedTargetId: string | null;
  secondaryTargetId?: string | null;
  votesMap: Record<string, number>;
  activeSpeakers: string[];
  packSpeakers?: string[];
  revealAllRoles?: boolean;
  mapBiome?: AgrouMapBiome;
  round?: number;
  mayorId?: string | null;
  onSelectPlayer: (playerId: string) => void;
  onVoteCampfireAbstain?: () => void;
}

const BIOME_2D_THEMES: Record<
  AgrouMapBiome,
  {
    dayBg: string;
    nightBg: string;
    groundDay: string;
    groundNight: string;
    treePrimary: string;
    treeSecondary: string;
    accentColor: string;
  }
> = {
  forest: {
    dayBg: 'linear-gradient(180deg, #2b3f52 0%, #3d5b54 45%, #2a3e28 100%)',
    nightBg: 'linear-gradient(180deg, #0b1220 0%, #162235 45%, #121c15 100%)',
    groundDay: '#496e35',
    groundNight: '#1d2d1d',
    treePrimary: '#1f3f29',
    treeSecondary: '#2d5734',
    accentColor: '#f5b82e',
  },
  frostpeak: {
    dayBg: 'linear-gradient(180deg, #5a87ab 0%, #9ac0dc 46%, #7d9ab2 100%)',
    nightBg: 'linear-gradient(180deg, #0c172a 0%, #1d324f 48%, #22354a 100%)',
    groundDay: '#c7dce9',
    groundNight: '#374c63',
    treePrimary: '#264947',
    treeSecondary: '#b9d6e8',
    accentColor: '#7dd3fc',
  },
  autumn: {
    dayBg: 'linear-gradient(180deg, #4b81ba 0%, #7db2d8 44%, #4f8034 100%)',
    nightBg: 'linear-gradient(180deg, #0d1830 0%, #1b2f4d 45%, #192b1a 100%)',
    groundDay: '#538934',
    groundNight: '#213a20',
    treePrimary: '#35662a',
    treeSecondary: '#588c38',
    accentColor: '#fde047',
  },
  cau_vang: {
    dayBg: 'linear-gradient(180deg, #4c88b8 0%, #9ed0e8 48%, #346042 100%)',
    nightBg: 'linear-gradient(180deg, #0e192c 0%, #1c314c 48%, #162922 100%)',
    groundDay: '#467330',
    groundNight: '#1d3421',
    treePrimary: '#24562a',
    treeSecondary: '#3d7c38',
    accentColor: '#eab308',
  },
  ha_long: {
    dayBg: 'linear-gradient(180deg, #5aa4b5 0%, #a7dce0 45%, #0f766e 100%)',
    nightBg: 'linear-gradient(180deg, #091726 0%, #123142 45%, #0c3336 100%)',
    groundDay: '#b8a582',
    groundNight: '#324242',
    treePrimary: '#20572c',
    treeSecondary: '#387838',
    accentColor: '#5eead4',
  },
  son_doong: {
    dayBg: 'linear-gradient(180deg, #212926 0%, #374a40 48%, #4d4338 100%)',
    nightBg: 'linear-gradient(180deg, #0b0e12 0%, #162124 48%, #211d19 100%)',
    groundDay: '#665a4b',
    groundNight: '#29241f',
    treePrimary: '#245c2c',
    treeSecondary: '#3e8238',
    accentColor: '#a7f3d0',
  },
  san_dinh: {
    dayBg: 'linear-gradient(180deg, #2f78c4 0%, #7db8e0 45%, #f6ebcf 100%)',
    nightBg: 'linear-gradient(180deg, #0c1430 0%, #182450 48%, #2c3a66 100%)',
    groundDay: '#b5654a',
    groundNight: '#5a3a38',
    treePrimary: '#4f7a34',
    treeSecondary: '#6e8f3c',
    accentColor: '#e0a526',
  },
  hoi_an: {
    dayBg: 'linear-gradient(180deg, #55426b 0%, #c98157 48%, #8f7b62 100%)',
    nightBg: 'linear-gradient(180deg, #0e1224 0%, #1d223c 48%, #2d2520 100%)',
    groundDay: '#94836c',
    groundNight: '#352e29',
    treePrimary: '#2c612d',
    treeSecondary: '#c93b7b',
    accentColor: '#fbbf24',
  },
};

const hex = (c: { getHexString: () => string }) => `#${c.getHexString()}`;

/** Flat painted backdrop sharing the 3D phase palette: 3 sky bands, the moon, the đình (or tree line), courtyard. */
const Backdrop2D: React.FC<{ mapBiome: AgrouMapBiome; phase: Phase; round: number; isTitleScreen: boolean; isNight: boolean }> = ({
  mapBiome,
  phase,
  round,
  isTitleScreen,
  isNight,
}) => {
  const theme = BIOME_2D_THEMES[mapBiome] || BIOME_2D_THEMES.san_dinh;
  const sanDinh = mapBiome === 'san_dinh';
  const light = resolveLightState({
    phase,
    round,
    isTitleScreen,
    isBlindfolded: false,
    isDeathCinematic: false,
    mapBiome,
    sincePhase: 99,
    prevPhase: null,
  });
  const ground = isNight ? theme.groundNight : theme.groundDay;
  return (
    <svg viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
      <rect width="1280" height="130" fill={hex(light.skyTop)} />
      <rect y="130" width="1280" height="110" fill={hex(light.skyMid)} />
      <rect y="240" width="1280" height="100" fill={hex(light.skyHorizon)} />
      <circle cx="900" cy="150" r="92" fill={light.isDay ? '#fff4cf' : hex(light.moonDisc)} />
      <path d="M0 340 L180 250 L360 310 L560 235 L770 320 L980 300 L1160 270 L1280 250 L1280 340 Z" fill={light.isDay ? '#5b7d68' : '#16223a'} />
      <rect y="330" width="1280" height="390" fill={sanDinh ? (isNight ? '#2a3022' : '#8f7750') : ground} />
      {sanDinh ? (
        <g>
          {/* Temple: curved two-tier roof, red columns */}
          <path d="M20 250 Q70 235 95 185 Q215 140 335 185 Q360 235 410 250 Q215 232 20 250 Z" fill="#7a3b26" stroke="#1e1a17" strokeWidth="4" />
          <path d="M55 300 Q105 285 125 252 Q215 228 305 252 Q325 285 375 300 Q215 284 55 300 Z" fill="#8e4a2e" stroke="#1e1a17" strokeWidth="4" />
          <path d="M95 296 H335 V360 H95 Z" fill="#4a2418" />
          <path d="M100 296 h12 v64 h-12z M160 296 h12 v64 h-12z M258 296 h12 v64 h-12z M318 296 h12 v64 h-12z" fill="#c8321f" />
          <path d="M80 360 H350 V378 H80 Z" fill="#8e8d84" />
          {/* Bamboo */}
          {[450, 472, 500, 530, 556, 590, 1090, 1118, 1140, 1172, 1198, 1226, 1250].map((x, i) => (
            <path key={x} d={`M${x} 345 q-4 -60 ${i % 2 ? 22 : -18} -${105 + (i % 4) * 16}`} stroke="#4f7a34" strokeWidth="6" fill="none" />
          ))}
          <ellipse cx="640" cy="440" rx="430" ry="190" fill={isNight ? '#6b3c34' : '#b5654a'} stroke="#8e8d84" strokeWidth="6" />
          <ellipse cx="1185" cy="368" rx="105" ry="24" fill={isNight ? '#24405a' : '#6fa79b'} stroke="#8e8d84" strokeWidth="5" />
          <path d="M1120 364 a20 7 0 1 0 40 0z M1185 378 a18 6 0 1 0 36 0z M1225 360 a16 6 0 1 0 32 0z" fill="#3f7a4a" />
        </g>
      ) : (
        <g>
          {[70, 150, 235, 320, 950, 1045, 1135, 1220].map((tx, i) => (
            <path key={tx} d={`M${tx} 185 L${tx - 42} 345 L${tx + 42} 345 Z`} fill={i % 2 === 0 ? theme.treePrimary : theme.treeSecondary} />
          ))}
          <ellipse cx="640" cy="420" rx="430" ry="190" fill={isNight ? '#2c2017' : '#bfa77e'} stroke={isNight ? '#4a3524' : '#8e734e'} strokeWidth="5" />
        </g>
      )}
      {/* Campfire glow */}
      <ellipse cx="640" cy="400" rx="150" ry="80" fill="#ff9436" opacity={light.isDay ? 0.18 : 0.32} />
    </svg>
  );
};

export const Village2DFallback: React.FC<Village2DFallbackProps> = ({
  players,
  userPlayerId,
  phase,
  lang,
  isTitleScreen,
  isPlayerAwakeAtNight,
  selectedTargetId,
  secondaryTargetId,
  votesMap,
  activeSpeakers,
  packSpeakers = [],
  revealAllRoles,
  mapBiome = 'san_dinh',
  mayorId = null,
  round = 1,
  onSelectPlayer,
  onVoteCampfireAbstain,
}) => {
  const theme = BIOME_2D_THEMES[mapBiome] || BIOME_2D_THEMES.san_dinh;
  const biomeMeta = AGROU_BIOMES[mapBiome] || AGROU_BIOMES.san_dinh;
  const isNight = phase === 'night' && !isTitleScreen;
  const me = players.find((p) => p.id === userPlayerId);
  const isBlindfolded = isNight && Boolean(me?.isAlive) && !isPlayerAwakeAtNight;
  const t = UI_TEXT[lang];
  const abstainCount = votesMap[CAMPFIRE_ABSTAIN_ID] || 0;
  // The HUD's vote board (`vote-prints`) shows every player and takes the taps: beside it the table keeps only the fire.
  // It hangs under the clock on a wide screen (positive: its bottom edge) and sits over the dock on a phone (negative:
  // the height it and everything under it take), so the fire goes to whichever side is free.
  const [boardEdge, setBoardEdge] = useState(0);
  useEffect(() => {
    if (phase !== 'day_voting') return setBoardEdge(0);
    const read = () => {
      const r = document.querySelector('[data-testid="vote-prints"]')?.getBoundingClientRect();
      setBoardEdge(!r ? 0 : Math.round(r.top < window.innerHeight / 2 ? r.bottom : r.top - window.innerHeight));
    };
    read();
    const id = setInterval(read, 400);
    return () => clearInterval(id);
  }, [phase]);

  // Short landscape: the HUD takes the top and the bottom, so a compact list replaces the circle in what is left.
  const [band, setBand] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const narrow = window.innerWidth < 640;
      if (!narrow && window.innerHeight > 500) return setBand(null);
      const top = document.querySelector('[data-testid="moon-dial"]')?.getBoundingClientRect().bottom ?? 88;
      const dock = document.querySelector('[data-tour-id="bottom-dock"]')?.getBoundingClientRect().top ?? window.innerHeight;
      setBand(`${narrow ? 'narrow' : 'short'} ${Math.round(top) + 4} ${Math.round(window.innerHeight - dock) + 4}`);
    };
    read();
    const id = setInterval(read, 400);
    return () => clearInterval(id);
  }, []);
  const [shape, ...edges] = band && !isTitleScreen ? band.split(' ') : [];
  const short = shape === 'short' ? edges.map(Number) : null;
  const tall = shape === 'narrow' ? edges.map(Number) : null;
  // Nobody to walk here: the thumbstick and jump would only cover the seats (index.css).
  useEffect(() => {
    document.documentElement.dataset.flat = '';
    return () => void delete document.documentElement.dataset.flat;
  }, []);

  const listChip = (p: Player, idx: number, compact: boolean) => {
    const isMe = p.id === userPlayerId;
    const isMayor = Boolean(mayorId && p.id === mayorId && p.isAlive);
    const isSelected = selectedTargetId === p.id || secondaryTargetId === p.id;
    const isSpeaking = activeSpeakers.includes(p.name) && p.isAlive;
    const isWolf = p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
    const showRole =
      !isTitleScreen && // the title chips are a demo: no roles
      (revealAllRoles ||
        phase === 'game_over' ||
        isMe ||
        (me && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') && isWolf));

    return (
      <button
        key={p.id}
        type="button"
        disabled={isTitleScreen}
        onClick={() => !isTitleScreen && onSelectPlayer(p.id)}
        className={`${compact ? 'min-h-11 px-1.5 py-1' : 'px-2.5 py-2'} rounded-xl border-2 text-left shadow-lg transition-all ${
          isTitleScreen ? 'cursor-default' : 'cursor-pointer active:scale-95'
        } ${
          !p.isAlive
            ? 'bg-indigo-950/85 border-celadon/60 text-celadon opacity-75'
            : isSelected
            ? phase === 'day_voting'
              ? 'bg-indigo-800 border-hoe ring-2 ring-hoe text-ivory'
              : 'bg-son border-hoe ring-2 ring-hoe text-ivory'
            : isMe
            ? 'bg-indigo-800/95 border-celadon text-ivory'
            : 'bg-indigo-900/90 border-indigo-700 text-ivory'
        }`}
      >
        <div className="flex items-center justify-between gap-1 text-sm leading-none">
          <span className="flex items-center gap-1">
            {compact && <span className="text-hoe font-mono text-[11px] font-extrabold">#{idx + 1}</span>}
            {p.isAlive ? <span>{p.avatar}</span> : <Ghost className="w-4 h-4" aria-hidden />}
            {isMayor && <span title={lang === 'vi' ? 'Thị trưởng' : 'Mayor'}><Crown className="w-4 h-4 text-hoe" aria-hidden /></span>}
            {isSpeaking && <Volume2 className={`w-3.5 h-3.5 ${packSpeakers.includes(p.name) ? 'text-danger' : 'text-celadon'}`} aria-hidden />}
          </span>
        </div>
        <div className={`${compact ? '' : 'mt-1'} text-[11px] font-extrabold truncate flex items-center gap-1`}>
          {!compact && <span className="text-hoe font-mono">#{idx + 1}</span>}
          <span className={compact ? 'whitespace-normal break-words line-clamp-2 leading-tight' : 'truncate'}>{p.name}</span>
          {/* the narrow short-screen chip keeps its width for the name: the border already marks me */}
          {isMe && !compact && <span className="text-celadon text-[10px]">{t.youSuffix}</span>}
        </div>
        {showRole && (
          <div className="text-[10px] font-mono text-[#fcd34d] font-bold truncate">
            {/* the short screen's narrow chip drops the gloss in brackets: "Bán Sói (Kẻ Bị Nguyền)" did not fit */}
            {compact ? ROLES[p.roleId].name[lang].replace(/\s*\(.*\)$/, '') : ROLES[p.roleId].name[lang]}
          </div>
        )}
      </button>
    );
  };

  return (
    <div
      data-testid="village-2d-fallback"
      data-biome={mapBiome}
      className="fixed inset-0 z-0 overflow-hidden select-none flex items-center justify-center"
      style={{
        background: isNight ? theme.nightBg : theme.dayBg,
        paddingTop: Math.max(boardEdge, 0),
        paddingBottom: Math.max(-boardEdge, 0),
      }}
    >
      <Backdrop2D mapBiome={mapBiome} phase={phase} round={round} isTitleScreen={Boolean(isTitleScreen)} isNight={isNight} />

      {/* Short landscape: one list for every table size, between the top HUD and the dock */}
      {short && !boardEdge && !isBlindfolded && (
        <div
          data-testid="village-2d-short-list"
          className="absolute inset-x-2 z-20 grid content-start auto-rows-max grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5 overflow-y-auto"
          style={{ top: short[0], bottom: short[1] }}
          // more rows than fit: the faded edge says there is more to scroll to
          ref={(el) => void (el && (el.style.maskImage = el.scrollHeight > el.clientHeight + 4 ? 'linear-gradient(to bottom, #000 calc(100% - 28px), transparent)' : ''))}
        >
          {players.map((p, idx) => listChip(p, idx, true))}
        </div>
      )}

      {/* Mobile Compact 2-Column Grid for >= 9 Players so seats never overlap on narrow screens */}
      {players.length >= 9 && !boardEdge && !short && (
        <div
          data-testid="village-2d-mobile-grid"
          className={`z-20 flex sm:hidden flex-col items-center gap-2.5 w-full max-w-[370px] px-3 ${tall ? 'absolute' : 'relative pt-14 pb-24'}`}
          style={tall ? { top: tall[0], bottom: tall[1] } : undefined}
        >
          <button
            type="button"
            data-testid="campfire-2d-mobile-btn"
            disabled={phase !== 'day_voting' || isTitleScreen}
            onClick={() => {
              if (phase === 'day_voting' && !isTitleScreen) {
                onVoteCampfireAbstain?.();
              }
            }}
            className={`w-full px-3 py-2 rounded-2xl border-2 flex items-center justify-center gap-2 shadow-xl ${
              phase === 'day_voting' && !isTitleScreen
                ? 'cursor-pointer'
                : 'cursor-default'
            } ${
              selectedTargetId === CAMPFIRE_ABSTAIN_ID
                ? 'border-celadon ring-2 ring-celadon/70'
                : 'border-[#e89c3e]'
            }`}
            style={{
              background:
                'linear-gradient(90deg, rgba(61,34,17,0.92) 0%, rgba(184,75,16,0.88) 50%, rgba(61,34,17,0.92) 100%)',
            }}
          >
            <Flame className="w-5 h-5 text-hoe animate-pulse" aria-hidden />
            <span className="text-xs font-extrabold text-[#fff8ed]">
              {phase === 'day_voting' && !isTitleScreen
                ? `${lang === 'vi' ? 'Lửa Trại — Phiếu trắng' : 'Campfire — Abstain'}${
                    abstainCount > 0 ? ` (${abstainCount})` : ''
                  }`
                : biomeMeta.name[lang]}
            </span>
          </button>

          {!isBlindfolded && (
            <div className="w-full flex-1 min-h-0 flex flex-col">
              <ScrollCue className={`grid grid-cols-2 auto-rows-max content-start gap-2 pr-0.5 ${tall ? '' : 'max-h-[54dvh]'}`}>
                {players.map((p, idx) => listChip(p, idx, false))}
              </ScrollCue>
            </div>
          )}
        </div>
      )}

      {/* Interactive Campfire Circle Container */}
      <div
        className={`relative w-full max-w-[920px] h-[440px] sm:h-[520px] max-h-full items-center justify-center ${
          short && !boardEdge ? 'hidden' : players.length >= 9 ? 'hidden sm:flex' : 'flex'
        }`}
        // An upright phone keeps the circle between the clock and the dock: the potions make the dock tall.
        style={tall && !boardEdge ? { position: 'absolute', top: tall[0], bottom: tall[1], height: 'auto' } : undefined}
      >
        {/* Central Animated Campfire (Clickable during day_voting to abstain) */}
        <button
          type="button"
          data-testid="campfire-2d-btn"
          disabled={phase !== 'day_voting' || isTitleScreen}
          onClick={() => {
            if (phase === 'day_voting' && !isTitleScreen) {
              onVoteCampfireAbstain?.();
            }
          }}
          title={
            phase === 'day_voting'
              ? lang === 'vi'
                ? 'Bấm Lửa Trại để bỏ phiếu trắng'
                : 'Click Campfire to Abstain'
              : biomeMeta.name[lang]
          }
          className={`relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full flex flex-col items-center justify-center transition-transform ${
            phase === 'day_voting' && !isTitleScreen
              ? 'cursor-pointer hover:scale-105'
              : 'cursor-default'
          } ${
            selectedTargetId === CAMPFIRE_ABSTAIN_ID
              ? 'ring-4 ring-celadon'
              : ''
          }`}
          style={{
            background:
              'radial-gradient(circle, rgba(255,196,77,0.9) 0%, rgba(232,111,36,0.75) 48%, rgba(61,34,17,0.85) 85%)',
            boxShadow: '0 0 42px rgba(245, 130, 32, 0.72)',
          }}
        >
          <Flame className="w-8 h-8 sm:w-10 sm:h-10 text-ivory animate-pulse" aria-hidden />
          {phase === 'day_voting' && !isTitleScreen && (
            <span className="mt-0.5 px-2 py-0.5 rounded-full bg-indigo-950/90 border border-hoe text-[10px] font-black text-ivory whitespace-nowrap">
              {lang === 'vi' ? 'Phiếu trắng' : 'Abstain'}
              {abstainCount > 0 ? ` (${abstainCount})` : ''}
            </span>
          )}
        </button>

        {/* Villager Seats Arranged Around Campfire */}
        {!isBlindfolded &&
          !boardEdge &&
          players.map((p, idx) => {
            const count = Math.max(1, players.length);
            const angle = seatAngle(idx, count);
            // A narrow phone's cards sit evenly: the 3D table's squeeze brings the top and bottom pairs into each other.
            const even = isTitleScreen ? angle : Math.PI / 2 + ((idx + 0.5) / count) * Math.PI * 2;
            const rx = count > 10 ? 41 : 37;
            const ry = count > 10 ? 39 : 35;
            const at = (a: number) => [`${50 + Math.cos(a) * rx}%`, `${52 + Math.sin(a) * ry}%`];
            const [[x, y], [nx, ny]] = [at(angle), at(even)];

            const isMe = p.id === userPlayerId;
            const isMayor = Boolean(mayorId && p.id === mayorId && p.isAlive);
            const isSelected = selectedTargetId === p.id || secondaryTargetId === p.id;
            const isSpeaking = activeSpeakers.includes(p.name) && p.isAlive;
            const isWolf = p.roleId === 'werewolf' || p.roleId === 'wolf_pup';
            const showRole =
              !isTitleScreen &&
              (revealAllRoles ||
                phase === 'game_over' ||
                isMe ||
                (me && (me.roleId === 'werewolf' || me.roleId === 'wolf_pup') && isWolf));

            return (
              <button
                key={p.id}
                type="button"
                disabled={isTitleScreen}
                onClick={() => !isTitleScreen && onSelectPlayer(p.id)}
                style={{ '--x': x, '--y': y, '--nx': nx, '--ny': ny, transform: 'translate(-50%, -50%)' } as React.CSSProperties}
                className={`absolute left-[var(--x)] top-[var(--y)] max-sm:left-[var(--nx)] max-sm:top-[var(--ny)] z-20 px-1.5 sm:px-2.5 py-1.5 rounded-2xl border-2 text-center shadow-xl transition-all ${
                  isTitleScreen ? 'cursor-default' : 'cursor-pointer hover:scale-105'
                } ${
                  !p.isAlive
                    ? 'bg-indigo-950/85 border-celadon/60 text-celadon opacity-75'
                    : isSelected
                    ? phase === 'day_voting'
                      ? 'bg-indigo-800 border-hoe ring-2 ring-hoe text-ivory scale-105'
                      : 'bg-son border-hoe ring-2 ring-hoe text-ivory scale-105'
                    : isMe
                    ? 'bg-indigo-800/95 border-celadon text-ivory'
                    : 'bg-indigo-900/90 border-indigo-700 text-ivory'
                }`}
              >
                <div className="flex items-center justify-center gap-1 text-base leading-none">
                  {/* a narrow phone has the number up here: beside the name it left no room for ten letters */}
                  {!isTitleScreen && <span className="sm:hidden text-hoe font-mono text-[11px] font-extrabold">#{idx + 1}</span>}
                  {p.isAlive ? <span>{p.avatar}</span> : <Ghost className="w-4 h-4" aria-hidden />}
                  {isMayor && <span title={lang === 'vi' ? 'Thị trưởng' : 'Mayor'}><Crown className="w-4 h-4 text-hoe" aria-hidden /></span>}
                  {isSpeaking && <Volume2 className={`w-3.5 h-3.5 ${packSpeakers.includes(p.name) ? 'text-danger' : 'text-celadon'}`} aria-hidden />}
                </div>
                {/* title demo chips: avatar only on phones, or neighbours overlap */}
                <div className={`mt-0.5 text-[11px] font-extrabold whitespace-nowrap flex items-center justify-center gap-1 ${isTitleScreen ? 'max-sm:hidden' : ''}`}>
                  <span className="max-sm:hidden text-hoe font-mono">#{idx + 1}</span>
                  <span className="max-w-[84px] sm:max-w-[78px] truncate">{p.name}</span>
                  {isMe && <span className="hidden sm:inline text-celadon text-[10px]">{t.youSuffix}</span>}
                </div>
                {showRole && (
                  <div className="text-[10px] font-mono text-[#fcd34d] font-bold">
                    {ROLES[p.roleId].name[lang]}
                  </div>
                )}
              </button>
            );
          })}
      </div>
    </div>
  );
};

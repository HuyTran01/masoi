import React from 'react';
import { RoleRevealRoster } from './RoleRevealRoster';
import { RoleArt } from './art/RoleArt';
import { CardBack } from './art/CardBack';
import type { NotebookTimelineEvent } from '../game/agrouMechanics';
import { coupleHeld, coupleHeldLine, heirIds, type MatchStory } from '../game/matchStory';
import type { BotThought } from '../game/botMind';
import { cleanThoughts, readingOrder, teaserThought } from '../game/botStory';
import { plainName } from '../game/botAi';
import { ThoughtPeek, useAfterLine } from './bots/AfterTalk';
import { BotMindSheet } from './bots/BotMindSheet';
import { ThoughtMark } from './bots/ThoughtMark';
import { getPersonalGameOverResult } from '../game/rules';
import { LobbyParticipant } from './RoomLobbyModal';
import { OnlinePlayerMatchView } from '../server/onlineMatchEngine';
import { RealtimeChatMessage, RealtimeTimerConfig } from '../server/realtimeRooms';
import { ChatMessage, GameMode, Language, Player, RoleId } from '../types/game';
import { UITranslationSchema } from '../utils/i18n';
import { realtimeClient } from '../utils/realtimeClient';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { tagMe } from '../utils/tagMe';
import { BookOpen, Check, ChevronRight, MessageSquare, Minus, Play, X } from 'lucide-react';
import { Button } from './ui/Button';
import { Seal } from './ui/Seal';
import { ScrollCue } from './ui/ScrollCue';
import { GiftButton, StoryButton } from './story/StoryButton';

const TEXT = {
  vi: {
    title: { werewolves: 'Phe Sói thắng: Sói đã chiếm nửa làng', villagers: 'Phe Dân thắng: hết Sói', lovers: 'Tình Nhân thắng: chỉ còn hai người', tanner: 'Kẻ Chán Đời thắng: đã bị cả làng treo cổ', draw: 'Hòa: không còn ai sống', quiet: 'Hòa: ba ngày đêm liền không ai chết' },
    you: { won: 'Bạn thắng', lost: 'Bạn thua', draw: 'Hòa', none: 'Không tính thắng' },
    nights: (n: number) => `${n} đêm`,
    moments: 'Khoảnh khắc chính',
    chat: 'Chat',
    notes: 'Nhật ký',
    covered: 'Máy chơi hộ tới hết ván: không tính thắng',
    thought: 'nghĩ',
  },
  en: {
    title: { werewolves: 'The wolves win: they are half the village', villagers: 'The village wins: no wolves left', lovers: 'The lovers win: only the two remain', tanner: 'The Tanner wins: hanged by the village', draw: 'Draw: nobody survived', quiet: 'Draw: three days and nights in a row without a death' },
    you: { won: 'You won', lost: 'You lost', draw: 'Draw', none: 'Not your win' },
    nights: (n: number) => `${n} ${n === 1 ? 'night' : 'nights'}`,
    moments: 'Key moments',
    chat: 'Chat',
    notes: 'Log',
    covered: 'A bot played to the end: not your win',
    thought: 'thought',
  },
} as const;

/** Fixed per winning side: --accent follows the viewer (celadon for a ghost). */
const TITLE_TONE: Record<string, string> = { werewolves: 'text-danger', villagers: 'text-calm' };

/** The big print for the winning side; a draw shows the card back. */
const WINNER_ART: Record<string, RoleId | undefined> = {
  werewolves: 'werewolf',
  villagers: 'villager',
  lovers: 'cupid',
  tanner: 'tanner',
};

export interface GameOverModalProps {
  /** Mounted but unseen while the farewell plays. */
  held?: boolean;
  gameMode: GameMode;
  gameResult: { winner: string; reason: string; rounds: number; eloDelta: number | null; eloNote?: 'online' | 'solo'; won: boolean; survivors: number; covered?: boolean; };
  handleStartMatch: (customCount?: number | undefined, forcedRole?: "random" | RoleId | undefined, modeOverride?: GameMode | undefined, customRoomId?: string | undefined, customParticipants?: LobbyParticipant[] | undefined, serverMatchRoles?: Record<string, RoleId> | undefined, serverTimerConfig?: RealtimeTimerConfig | undefined, autoOpenRoleCard?: boolean, initialMatchView?: OnlinePlayerMatchView | undefined, initialServerNow?: number | undefined, initialChatMessages?: RealtimeChatMessage[] | undefined) => void;
  lang: Language;
  me: Player;
  onOpenChat?: () => void;
  /** Online, on a server that reopens the room: everybody takes themselves back to the lobby. */
  onBackToRoom?: () => void;
  onOpenNotebook?: () => void;
  /** The viewer's own match log (already filtered to what they saw); the last events are shown. */
  moments?: NotebookTimelineEvent[];
  players: Player[];
  /** Online only: an add-friend button for another real player. */
  renderQuickFriend?: (userId: string, big?: boolean) => React.ReactNode;
  turnedCursedIds?: string[];
  /** The match as recorded night by night; null/undefined = nothing to tell (older room). */
  story?: MatchStory | null;
  /** What the bots said and really thought, day by day (both modes); shown by the result screen's own panel. */
  thoughts?: BotThought[];
  /** The chat: a bot's line said on this screen also pops over its card. */
  messages?: ChatMessage[];
  leaveMatch: () => void;
  roomId: string;
  t: UITranslationSchema;
}

export function GameOverModal({
  held = false,
  gameMode,
  gameResult,
  handleStartMatch,
  lang,
  me,
  onOpenChat,
  onBackToRoom,
  onOpenNotebook,
  moments = [],
  players,
  story,
  renderQuickFriend,
  turnedCursedIds,
  thoughts,
  messages = [],
  leaveMatch,
  roomId,
  t,
}: GameOverModalProps) {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useFocusTrap(!held, dialogRef);
  // Only deaths: a quiet night or a seer check never decides a match.
  const keyMoments = moments.filter((m) => m.tone === 'death').slice(-3).reverse();
  // why the wolves had the numbers and the match went on: said once, and only here, with everything revealed
  const couple = coupleHeld(story, players);
  const personalResult = getPersonalGameOverResult(me, gameResult.winner, lang, gameResult.won);
  const tx = TEXT[lang] || TEXT.en;
  const winner = (gameResult.winner === 'draw' && gameResult.survivors > 0 ? 'quiet' : gameResult.winner in tx.title ? gameResult.winner : 'villagers') as keyof typeof tx.title;
  const art = WINNER_ART[winner];
  const eloNote = gameResult.covered ? tx.covered : gameResult.eloNote === 'solo' ? t.eloNotCountedSolo : t.eloNotCounted;
  const coveredId = gameResult.covered ? me.id : undefined;
  // A bot held the seat to the end and its side won: neither a win nor a loss. The side is the headline.
  const verdict = gameResult.covered ? 'none' : personalResult.isDraw ? 'draw' : personalResult.won ? 'won' : 'lost';
  const [side, how = ''] = tx.title[winner].split(': ');
  const waitingHost = gameMode === 'online' && !me.isHost && !onBackToRoom;
  // "Inside their heads": nothing at all without data (AI off, an older match or server).
  const table = React.useMemo(() => ({ thoughts: cleanThoughts(thoughts, players, lang), players, story, meId: me.id }), [thoughts, players, story, me.id, lang]);
  const order = React.useMemo(() => readingOrder(table), [table]);
  const teaser = React.useMemo(() => teaserThought(table), [table]);
  const mindIds = React.useMemo(() => new Set(order), [order]);
  const [mind, setMind] = React.useState<{ id: string; at?: number } | null>(null);
  const teaserName = plainName(players.find((p) => p.id === teaser?.playerId)?.name ?? '');
  // What a bot says now takes the teaser's strip, whole: no bubble over a face, nothing cut.
  const [peeking, setPeeking] = React.useState(false);
  const said = useAfterLine(messages, players, held || Boolean(mind) || peeking);
  // a short screen has no height to give the line, but free scene beside the panel: it goes there
  const aside = said && window.matchMedia('(max-height: 500px)').matches;
  const line = said && (
    <p data-testid="after-talk-line" aria-hidden className={`rounded-cut border-2 border-ink bg-ivory px-2.5 py-0.5 font-semibold leading-snug text-ink [overflow-wrap:anywhere] motion-safe:animate-toast-in ${aside ? 'ml-2 min-w-0 flex-1 self-end text-caption' : 'shrink-0 order-2 min-h-11 content-center text-caption [@media(max-height:700px)]:!text-[12px]'}`}>
      <b>{plainName(players.find((p) => p.id === said.playerId)?.name ?? '')}</b>: {said.text}
    </p>
  );
  // The teaser never costs a card: where it would push the panel into scrolling, the marks on the cards say it alone.
  const teaserRef = React.useRef<HTMLButtonElement>(null);
  const fitTeaser = () => {
    const el = teaserRef.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    el.style.display = '';
    if (box.scrollHeight > box.clientHeight + 1) el.style.display = 'none';
  };
  React.useLayoutEffect(fitTeaser);
  React.useEffect(() => {
    window.addEventListener('resize', fitTeaser);
    void document.fonts?.ready.then(fitTeaser);
    return () => window.removeEventListener('resize', fitTeaser);
  }, []);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t.finalResultBadge}
      data-testid="game-over-modal"
      className={`fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-start sm:p-6 [@media(max-height:500px)]:!justify-start [@media(max-height:500px)]:!p-2 [@media(max-height:400px)]:!py-1 pointer-events-auto${held ? ' invisible' : ''}`}
    >
      <div className={`ui-panel ${held ? '' : 'animate-sheet-up'} ${personalResult.won ? '' : '!bg-none'} flex flex-col w-full max-h-[86dvh] [@media(max-height:700px)_and_(min-height:501px)]:max-sm:!max-h-[94dvh] overflow-hidden ${said ? '[@media(max-height:700px)_and_(min-height:501px)]:max-sm:!max-h-[99dvh] ' : ''}sm:max-h-none sm:w-[35rem] [@media(max-height:500px)]:!w-[59vw] [@media(max-height:500px)]:min-w-[min(100%,20rem)] [@media(max-height:500px)]:!max-h-none [@media(max-height:500px)]:self-stretch pb-[env(safe-area-inset-bottom)]`}>
        {/* Scrolling body; the buttons are a separate footer so they never sit on top of the cards. */}
        {/* Short landscape: the panel takes the left 59% so the 3D scene (winners cheering) shows on the right; one column, scrolls. */}
        {/* Sized so up to 8 role cards are all in view on a desktop and an upright phone; more than that scrolls. */}
        <ScrollCue className="p-4 pb-3 [@media(max-height:500px)]:p-2 [@media(max-height:500px)]:!py-0.5 flex flex-col gap-2 [@media(max-height:500px)]:gap-1">
          <div className="shrink-0 flex gap-3 sm:gap-4 items-center pb-2 [@media(max-height:500px)]:pb-0">
            {/* The winning side as a print, with the viewer's own verdict stamped on it once the panel is in. */}
            <div className="relative shrink-0 w-20 sm:w-24 [@media(max-height:500px)]:!w-10 [@media(max-height:400px)]:!w-9">
              <div className="rounded-cut border-4 border-ink overflow-hidden">
                {art ? <RoleArt role={art} className="block w-full aspect-[300/380]" /> : <CardBack className="block w-full aspect-[3/5]" />}
              </div>
              <div data-testid="gameover-personal-result" className="absolute -left-2 -bottom-2 origin-bottom-left [@media(max-height:500px)]:scale-[.44]">
                <Seal size={64} stamp className="[animation-delay:.3s]" label={verdict === 'none' ? tx.you.none : personalResult.label.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '')}>
                  {verdict === 'draw' || verdict === 'none' ? <Minus className="w-8 h-8" strokeWidth={3.5} aria-hidden /> : verdict === 'won' ? <Check className="w-8 h-8" strokeWidth={3.5} aria-hidden /> : <X className="w-8 h-8" strokeWidth={3.5} aria-hidden />}
                </Seal>
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-0.5 [@media(max-height:500px)]:space-y-0">
              {/* The player's own verdict is the headline: "the wolves win" over a loss read like a win. */}
              <h3 className={`flex flex-wrap items-baseline gap-x-2 font-title text-title [@media(max-height:400px)]:!text-name leading-[1.1] [@media(max-height:500px)]:!text-name ${verdict === 'won' ? 'text-calm' : verdict === 'lost' ? 'text-danger' : 'text-fg'}`}>
                <span className={verdict === 'none' ? '' : 'whitespace-nowrap'}>{verdict === 'none' ? side : tx.you[verdict]}</span>
                <span data-testid="gameover-nights" className="whitespace-nowrap font-sans text-caption text-fg-muted">{tx.nights(gameResult.rounds)}</span>
                {gameResult.eloDelta === null && <span className="hidden [@media(max-height:500px)]:inline font-sans font-normal text-[12px] text-fg-muted">{eloNote}</span>}
                {gameResult.eloDelta !== null && (
                  <span className={`whitespace-nowrap font-title text-name tabular-nums ${gameResult.eloDelta >= 0 ? 'text-calm' : 'text-danger'}`}>
                    {gameResult.eloDelta >= 0 ? `+${gameResult.eloDelta}` : gameResult.eloDelta} ELO
                  </span>
                )}
              </h3>
              <p data-testid="gameover-reason" className={`text-body [@media(max-height:400px)]:!text-caption font-bold leading-snug text-balance ${TITLE_TONE[winner] ?? 'text-fg'}`}>{verdict === 'none' ? how.replace(/^./, (c) => c.toUpperCase()) : tx.title[winner]}</p>
              {gameResult.eloDelta === null && <p data-testid="gameover-elo-info" className={`text-[12px] text-fg-muted [@media(max-height:500px)]:hidden${said ? ' [@media(max-height:700px)]:hidden' : ''}`}>{eloNote}</p>}
            </div>
          </div>

          <div className="shrink-0 min-w-0 order-3 mt-1">
            <RoleRevealRoster players={players} turnedCursedIds={turnedCursedIds} copiedIds={heirIds(story, players)} meId={me.id} noWinId={coveredId} lang={lang} winner={gameResult.winner} scroll={false}
              headerAction={
                // wide enough that the story button's 7px frame stays off the paper beside it, even while it shakes
                <span className="flex items-center gap-2.5">
                  <StoryButton story={story} players={players} winner={gameResult.winner} lang={lang} coveredId={coveredId} />
                  {!coveredId && <GiftButton story={story} players={players} winner={gameResult.winner} seat={players.findIndex((p) => p.id === me.id)} lang={lang} />}
                </span>
              }
              renderAction={gameMode === 'online' && renderQuickFriend ? (id) => renderQuickFriend(id, true) : undefined}
              mindIds={mindIds} onOpenMind={(id) => setMind({ id })} />
          </div>

          {!aside && line}

          {teaser && (
            // One line to make the cards worth tapping. A screen too short for it keeps the marks on the cards only.
            <button
              ref={teaserRef}
              type="button"
              data-testid="mind-teaser"
              aria-haspopup="dialog"
              onClick={() => setMind({ id: teaser.playerId, at: teaser.at })}
              className={`shrink-0 order-2 flex min-w-0 items-center gap-2 min-h-11 rounded-cut border-2 border-ink bg-indigo-900 px-2.5 py-0.5 text-left text-ivory cursor-pointer [@media(max-height:500px)]:hidden${said ? ' !hidden' : ''}`}
            >
              <ThoughtMark className="shrink-0 w-6 h-6" />
              <span className="min-w-0 flex-1 text-caption leading-snug line-clamp-2 [overflow-wrap:anywhere]">
                <b>{teaserName}</b> {tx.thought}: <i>“{teaser.think}”</i>
              </span>
              <ChevronRight className="shrink-0 w-4 h-4 text-hoe" aria-hidden />
            </button>
          )}

          {(keyMoments.length > 0 || couple) && (
            // Above the cards, newest first: the death that ended the match is the first line.
            <section data-testid="gameover-moments" className={`shrink-0 min-w-0 space-y-1 order-2 ${couple ? '' : `[@media(max-height:500px)]:hidden${said ? ' [@media(max-height:700px)]:hidden' : ''}`}`}>
              <h4 className="sr-only">{tx.moments}</h4>
              <ul className="space-y-1 text-[0.875rem] leading-snug">
                {keyMoments.map((ev) => (
                  // Phone, either way up: only the deciding line, so the roles stay in view.
                  <li key={ev.id} className={`border-l-4 border-accent pl-2 portrait:[&:not(:first-child)]:hidden [@media(max-height:500px)]:[&:not(:first-child)]:hidden ${couple ? '[@media(max-height:500px)]:hidden' : ''}`}>
                    <b>{ev.phaseLabel}</b> · {/* The label already says which night. */}
                    {tagMe(ev.text.replace(/^(\p{Extended_Pictographic}\uFE0F?\s*)+/u, '').replace(/^(Đêm qua|Last night):\s*/, ''), me.name, lang, players.map((p) => p.name))}
                  </li>
                ))}
                {couple && (
                  <li data-testid="gameover-couple-held" className="border-l-4 border-accent pl-2">{coupleHeldLine(couple, players, lang)}</li>
                )}
              </ul>
            </section>
          )}
        </ScrollCue>

        <div className="@container shrink-0 border-t-2 border-edge px-4 py-2 [@media(max-height:400px)]:!py-1 flex flex-col gap-2 [@media(max-height:500px)]:!py-2 [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-2 [@media(min-width:640px)_and_(min-height:501px)]:flex-row [@media(min-width:640px)_and_(min-height:501px)]:items-center">
          {waitingHost ? (
            <p data-testid="gameover-online-waiting-host" className="flex-1 py-2 text-center font-bold text-fg-muted [@media(max-height:500px)]:min-w-0 [@media(max-height:500px)]:!py-0 [@media(max-height:500px)]:text-[12px] [@media(max-height:500px)]:leading-[14px]">
              {t.waitingHostRematch.replace(/^⏳\s*/, '')}
            </p>
          ) : (
            <Button
              variant="primary"
              data-testid={gameMode === 'online' ? 'gameover-online-rematch-btn' : 'gameover-rematch-btn'}
              onClick={() =>
                gameMode === 'online'
                  ? onBackToRoom
                    ? onBackToRoom()
                    : realtimeClient.restartMatch(roomId)
                  : // true = reveal the new role card like a fresh start
                    handleStartMatch(undefined, undefined, undefined, undefined, undefined, undefined, undefined, true)
              }
              className="w-full [@media(max-height:500px)]:!min-h-11 [@media(max-height:500px)]:!w-auto [@media(max-height:500px)]:@max-[29rem]:!px-3 [@media(max-height:500px)]:flex-auto [@media(min-width:640px)_and_(min-height:501px)]:flex-1 whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden />
              {t.playAgainBtn}
            </Button>
          )}
          <div className="flex items-center justify-between gap-2 [@media(max-height:500px)]:flex-1">
            <Button variant="ghost" onClick={leaveMatch} className="whitespace-nowrap !px-1">
              {t.backToTitleBtn}
            </Button>
            <span className="flex gap-2">
              {onOpenChat && (
                <Button data-testid="gameover-open-chat-btn" onClick={onOpenChat} className="whitespace-nowrap !px-3">
                  <MessageSquare className="w-4 h-4" aria-hidden />
                  <span className="[@media(max-height:500px)]:@max-[29rem]:sr-only">{tx.chat}</span>
                </Button>
              )}
              {onOpenNotebook && (
                <Button data-testid="gameover-open-notebook-btn" onClick={onOpenNotebook} className="whitespace-nowrap !px-3">
                  <BookOpen className="w-4 h-4" aria-hidden />
                  <span className="[@media(max-height:500px)]:@max-[29rem]:sr-only">{tx.notes}</span>
                </Button>
              )}
            </span>
          </div>
        </div>
      </div>
      {aside && line}
      <ThoughtPeek held={held} reading={Boolean(mind)} onUp={setPeeking}
        // a screen with no room for the teaser line: its thought grows out of the card for a moment instead
        peek={teaser && { playerId: teaser.playerId, text: teaser.think, label: `${teaserName} ${tx.thought}`, needed: () => !teaserRef.current?.offsetParent, open: () => setMind({ id: teaser.playerId, at: teaser.at }) }} />
      {mind && <BotMindSheet table={table} order={order} lang={lang} startId={mind.id} startAt={mind.at} onClose={() => setMind(null)} />}
    </div>
  );
}

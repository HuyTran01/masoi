// The "typing" mark of bots. A small store outside React: Online feeds it from the socket, Solo calls showTyping,
// the chat list and the nameplates read it. A line that arrives after its dots becomes a bubble, long enough to read:
// lines that come faster than that wait their turn.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ChatMessage, Phase } from '../types/game.ts';
import { realtimeClient } from './realtimeClient.ts';
import { onSoloTyping, type BotTyping } from '../game/botMind.ts';

export type TypingChannel = BotTyping['channel'];
export interface Talk {
  playerId: string;
  channel: TypingChannel;
  /** Set once the line is out: the bubble over its head. */
  said?: string;
}

/** A line that cannot start this soon after it reached the chat is old news: the bubble lets it go. */
const LAG_MS = 4000;
/** The time a line needs to be read before another may take its place; never past the lag above. */
export const readMs = (text: string): number => Math.min(LAG_MS, Math.max(2000, 500 + text.trim().split(/\s+/).length * 250));
/** How long it stays when nothing waits behind it. */
const stayMs = (text: string): number => Math.max(readMs(text), Math.min(3000 + text.length * 30, 6000));
// What the player has to read, ready-made or not. 3, never dropped: an answer to a person, a ballot torn or moved and
// the word with it, a claim, a defence, the pack and the dead. 2: one bot answering another, which waits behind those
// and goes only when it is far behind. 0: a vote call or other ready-made line, first to go. 1: the rest.
const weightOf = (id: string): number =>
  /^bot_(reply|rv_said|rv_torn|rv_moved|claim|defend|wolf_|ghost)/.test(id) ? 3 : /^bot_answer/.test(id) ? 2 : /_can(_|$)|^bot_(ack|day|rally|rv_shout)(_|$)/.test(id) ? 0 : 1;
const ANSWER_LAG_MS = 6000;
/** A phone holds one sentence over the table, a wider screen two (the same cut as projectLabels). */
const room = (): number => (typeof innerWidth === 'number' && Math.min(innerWidth, innerHeight) < 500 ? 1 : 2);

type Line = Required<Talk>;
type Timer = ReturnType<typeof setTimeout>;
let talks: readonly Talk[] = [];
const dots = new Map<string, { talk: Talk; timer: Timer }>();
/** Oldest first. `read`: it has had its reading time and may give way. */
let shown: Array<{ line: Line; read: boolean; timers: Timer[] }> = [];
let waiting: Array<{ line: Line; weight: number; timer?: Timer }> = [];
const listeners = new Set<() => void>();

// lines first: a head that is both saying and typing again shows the line
function publish() {
  const next = [...shown.map((s) => s.line), ...[...dots.values()].map((d) => d.talk)];
  if (!next.length && !talks.length) return;
  talks = next;
  listeners.forEach((l) => l());
}

function drop(entry: (typeof shown)[number]) {
  entry.timers.forEach(clearTimeout);
  shown = shown.filter((s) => s !== entry);
}

function show(line: Line) {
  const entry = { line, read: false, timers: [] as Timer[] };
  entry.timers.push(
    setTimeout(() => {
      entry.read = true;
      fill();
    }, readMs(line.said)),
    setTimeout(() => {
      drop(entry);
      fill();
    }, stayMs(line.said))
  );
  shown.push(entry);
}

/** Gives every free or read bubble to what waits, the answers to people first. */
function fill() {
  for (const next of [...waiting].sort((a, b) => b.weight - a.weight)) {
    const own = shown.find((s) => s.line.playerId === next.line.playerId);
    // one bubble a head: its next line waits until this one is read
    const out = own ? (own.read ? own : null) : shown.length < room() ? undefined : (shown.find((s) => s.read) ?? null);
    if (out === null) continue;
    if (out) drop(out);
    clearTimeout(next.timer);
    waiting = waiting.filter((w) => w !== next);
    show(next.line);
  }
  publish();
}

function unDot(playerId: string) {
  clearTimeout(dots.get(playerId)?.timer);
  dots.delete(playerId);
}

export function showTyping(ev: unknown): void {
  const { playerId, channel, ms } = (ev ?? {}) as Partial<BotTyping>;
  if (typeof playerId !== 'string' || !playerId || !(channel === 'main' || channel === 'wolf' || channel === 'ghost') || !Number.isFinite(ms)) return;
  unDot(playerId);
  const timer = setTimeout(() => {
    dots.delete(playerId);
    publish();
  }, Math.min(Math.max(ms!, 0), 20_000) + 800);
  dots.set(playerId, { talk: { playerId, channel }, timer });
  publish();
}

/** The line is in the chat: its dots turn into what was said. A line nobody was typing shows no bubble. */
export function botSaid(playerId: string, channel: TypingChannel, text: string, id = ''): void {
  if (dots.get(playerId)?.talk.channel !== channel) return;
  unDot(playerId);
  const entry = { line: { playerId, channel, said: text }, weight: weightOf(id) } as (typeof waiting)[number];
  if (entry.weight < 3)
    entry.timer = setTimeout(
      () => {
        waiting = waiting.filter((w) => w !== entry);
      },
      // a little over: a line whose turn comes at exactly the limit still gets it
      (entry.weight === 2 ? ANSWER_LAG_MS : LAG_MS) + 200
    );
  waiting.push(entry);
  fill();
}

export function clearTyping(): void {
  dots.forEach((d) => clearTimeout(d.timer));
  dots.clear();
  waiting.forEach((w) => clearTimeout(w.timer));
  waiting = [];
  [...shown].forEach(drop);
  publish();
}

export const typingNow = () => talks;
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useTyping = () => useSyncExternalStore(subscribe, typingNow, typingNow);

/** One call in App: takes the server's events and the Solo bots', follows the chat, and forgets on a new phase, match, leave or pause. */
export function useTypingFeed(messages: ChatMessage[], phase: Phase, match: string, paused: boolean): void {
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  useEffect(() => {
    const show = (e: unknown) => {
      if (!pausedRef.current) showTyping(e);
    };
    const offline = onSoloTyping(show);
    const online = realtimeClient.subscribe((evt) => {
      // not in the client's event union: a client that does not know it ignores it
      if ((evt as unknown as { type: string }).type === 'room:typing') show(evt);
    });
    return () => {
      offline();
      online();
    };
  }, []);
  useEffect(clearTyping, [phase, match, paused]);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const m of messages) {
      if (seen.current.has(m.id)) continue;
      seen.current.add(m.id);
      if (!m.isSystem) botSaid(m.senderId, m.isWolf ? 'wolf' : m.isGhost ? 'ghost' : 'main', m.text, m.id);
    }
  }, [messages]);
}

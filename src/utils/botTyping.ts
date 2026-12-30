// The "typing" mark of bots. A small store outside React: Online feeds it from the socket, Solo calls showTyping,
// the chat list and the nameplates read it. A line that arrives after its dots becomes a bubble for a few seconds.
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

let talks: readonly Talk[] = [];
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
const publish = (next: readonly Talk[]) => {
  talks = next;
  listeners.forEach((l) => l());
};

function put(talk: Talk, ms: number) {
  clearTimeout(timers.get(talk.playerId));
  timers.set(talk.playerId, setTimeout(() => publish(talks.filter((t) => t.playerId !== talk.playerId)), ms));
  publish([...talks.filter((t) => t.playerId !== talk.playerId), talk]);
}

export function showTyping(ev: unknown): void {
  const { playerId, channel, ms } = (ev ?? {}) as Partial<BotTyping>;
  if (typeof playerId !== 'string' || !playerId || !(channel === 'main' || channel === 'wolf' || channel === 'ghost') || !Number.isFinite(ms)) return;
  put({ playerId, channel }, Math.min(Math.max(ms!, 0), 20_000) + 800);
}

/** The line is in the chat: its dots turn into what was said. A line nobody was typing shows no bubble. */
export function botSaid(playerId: string, channel: TypingChannel, text: string): void {
  if (!talks.some((t) => t.playerId === playerId && t.channel === channel && !t.said)) return;
  put({ playerId, channel, said: text }, Math.min(3000 + text.length * 30, 6000));
}

export function clearTyping(): void {
  timers.forEach(clearTimeout);
  timers.clear();
  if (talks.length) publish([]);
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
      if (!m.isSystem) botSaid(m.senderId, m.isWolf ? 'wolf' : m.isGhost ? 'ghost' : 'main', m.text);
    }
  }, [messages]);
}

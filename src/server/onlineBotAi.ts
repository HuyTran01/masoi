// Online LLM bots. The engine stays synchronous and rule-based: it applies the classic bot decision first,
// then this director asks the LLM and, if the answer is legal AND the match is still in the same step/phase,
// overrides it. Any failure just leaves the rule-based decision in place (the game never waits on the LLM).
// Each call carries one bot's perspective only (the wolf pack shares one call). See game/botAi.ts.
import { getDyingWolfVictimsForWitch } from '../game/rules.ts';
import { buildBaseView, mentionsName, packFor, replyFrom, toViewChat, type BotAiView } from '../game/botAi.ts';
import type { Player } from '../types/game.ts';
import {
  applyBotAiNightDecision,
  applyBotAiVote,
  getBotOnlyNightStep,
  type OnlineMatchState,
} from './onlineMatchEngine.ts';
import type { BotAiHooks, RealtimeChatMessage, RealtimeRoomManager, RealtimeRoomState } from './realtimeRooms.ts';
import type { AiService } from './aiService.ts';

export interface OnlineBotAiOptions {
  ai: AiService;
  rooms: RealtimeRoomManager;
  /** Called after an async result changed a room: chat → broadcast that message, state → broadcast room state. */
  onChange: (code: string, what: { chat?: RealtimeChatMessage; state?: boolean }) => void;
}


/** Everything a night/vote/chat view may carry for ONE bot: own role + what that role legitimately knows. */
export function buildOnlineBotView(
  kind: BotAiView['kind'],
  room: Pick<RealtimeRoomState, 'chatMessages'>,
  match: OnlineMatchState,
  bot: Player,
  step?: BotAiView['step']
): BotAiView {
  const chat = toViewChat(room.chatMessages);
  const view = buildBaseView(kind, 'both', match.round, bot, match.players, chat, match.mayorId);
  if (step) view.step = step;
  view.pack = packFor(bot, match.players);
  if (bot.loverId) view.lover = bot.loverId;
  if (bot.roleId === 'seer') {
    const wolves = new Set(match.knownWolfIdsByBotSeer);
    const seen = new Map<string, boolean>();
    for (const id of match.checkedIdsByBotSeer ?? []) seen.set(id, wolves.has(id));
    for (const id of wolves) seen.set(id, true);
    view.seen = [...seen].map(([id, wolf]) => ({ id, wolf }));
  }
  if (step === 'witch') {
    view.witch = {
      healLeft: !bot.hasUsedHeal,
      poisonLeft: !bot.hasUsedPoison,
      victims: getDyingWolfVictimsForWitch(match.players, match.nightActions, match.wolfPupFrenzy),
    };
  }
  if (step === 'bodyguard') view.banned = match.players.filter((p) => p.protectedLastNight).map((p) => p.id);
  if (match.wolfPupFrenzy) view.frenzy = true;
  if (kind === 'vote') view.votes = match.dayVotes.map((v) => ({ voter: v.voterId, target: v.targetId }));
  return view;
}

export function createOnlineBotAi(o: OnlineBotAiOptions): BotAiHooks {
  const { ai, rooms } = o;
  const started = new Set<string>();
  const matchByRoom = new Map<string, number>();
  const voteInflight = new Map<string, number>();
  const chatInflight = new Set<string>();

  const forget = (code: string, matchId: number) => {
    // Bound memory: keys of finished matches are useless.
    for (const k of started) if (k.startsWith(`${code}:`) && !k.startsWith(`${code}:${matchId}:`)) started.delete(k);
  };

  function launchNight(code: string, match: OnlineMatchState, room: RealtimeRoomState): void {
    const job = getBotOnlyNightStep(match);
    if (!job) return;
    const key = `${code}:${match.matchId}:${match.round}:n${match.nightStepIndex}`;
    if (started.has(key) || match.botAiNightKey === key) return;
    if (ai.peek('online') === undefined) return; // config not loaded yet: retry on the next poke
    started.add(key);
    match.botAiNightKey = key;
    if (!ai.peek('online')) return;
    const expect = { matchId: match.matchId, round: match.round, stepIndex: match.nightStepIndex };
    const stepKey = job.step.key;
    // The wolf pack is one decision; every other role has one actor.
    const actors = stepKey === 'werewolf' ? job.actors.slice(0, 1) : job.actors;
    for (const bot of actors) {
      const view = buildOnlineBotView('night', room, match, bot, stepKey);
      void ai.decide(view, 'online', `${code}:${match.matchId}`).then((d) => {
        if (!d || d.kind !== 'night') return;
        const changed = rooms.withLive(code, (_r, m, bridge) => applyBotAiNightDecision(m, bridge, expect, d));
        if (changed) o.onChange(code, {}); // hidden from clients; only marks the snapshot dirty
        else ai.noteFallback('online', 'night', 'đã qua bước này / không hợp lệ');
      });
    }
  }

  function launchVotes(code: string, match: OnlineMatchState, room: RealtimeRoomState): void {
    if (match.phase !== 'day_voting') return;
    const key = `${code}:${match.matchId}:${match.round}:v`;
    if (started.has(key) || match.botAiVoteKey === key) return;
    if (ai.peek('online') === undefined) return;
    started.add(key);
    match.botAiVoteKey = key;
    if (!ai.peek('online')) return;
    const expect = { matchId: match.matchId, round: match.round };
    for (const bot of match.players.filter((p) => p.isBot && p.isAlive)) {
      const view = buildOnlineBotView('vote', room, match, bot);
      voteInflight.set(code, (voteInflight.get(code) ?? 0) + 1);
      void ai
        .decide(view, 'online', `${code}:${match.matchId}`)
        .then((d) => {
          if (!d || d.kind !== 'vote') return;
          const changed = rooms.withLive(code, (_r, m, bridge) => applyBotAiVote(m, bridge, expect, bot.id, d.target));
          if (changed) o.onChange(code, { state: true });
          else ai.noteFallback('online', 'vote', 'đã qua bước này / không hợp lệ');
        })
        .finally(() => voteInflight.set(code, Math.max(0, (voteInflight.get(code) ?? 1) - 1)));
    }
  }

  type Speaker = { id: string; senderId: string; senderName: string };

  /** Appends one bot line if the day discussion of that match/round is still running. queued = also drops it from the held-back list. */
  function postLine(code: string, expect: { matchId: number; round: number }, line: Speaker, vi: string, en: string | undefined, queued: boolean): void {
    let msg: RealtimeChatMessage | null = null;
    rooms.withLive(code, (_r, m, bridge) => {
      if (m.phase !== 'day_discussion' || m.matchId !== expect.matchId || m.round !== expect.round) return false;
      if (queued) {
        const idx = m.botDayLines?.findIndex((l) => l.id === line.id) ?? -1;
        if (idx < 0) return false;
        m.botDayLines!.splice(idx, 1);
      }
      msg = {
        id: line.id,
        senderId: line.senderId,
        senderName: line.senderName,
        text: vi,
        textEn: en,
        timestamp: Date.now(),
        isSystem: false,
        isGhost: false,
      };
      bridge.appendChat(msg);
      return true;
    });
    if (msg) o.onChange(code, { chat: msg });
    else if (!queued) ai.noteFallback('online', 'chat', 'hết giờ thảo luận, bỏ câu trả lời');
  }

  const REPLY_PER_ROUND = 6;
  const replyState = new Map<string, { lastId?: string; matchId: number; round: number; n: number; busy: boolean }>();

  /** A living human spoke in the day discussion: one bot answers (the one named in the message, else a random one). */
  function maybeReply(code: string): void {
    if (ai.peek('online') !== true) return;
    const jobs: Array<{ view: BotAiView; speaker: Speaker; expect: { matchId: number; round: number } }> = [];
    rooms.withLive(code, (room, match) => {
      if (match.phase !== 'day_discussion') return false;
      const st = replyState.get(code) ?? { matchId: match.matchId, round: match.round, n: 0, busy: false };
      if (st.matchId !== match.matchId || st.round !== match.round) Object.assign(st, { matchId: match.matchId, round: match.round, n: 0 });
      replyState.set(code, st);
      const last = [...room.chatMessages].reverse().find((m) => !m.isSystem && !m.isGhost);
      if (!last || last.id === st.lastId) return false;
      const human = match.players.find((p) => p.id === last.senderId && !p.isBot && p.isAlive);
      if (!human) {
        if (last.senderId.startsWith('bot_')) st.lastId = last.id; // bots' own lines never trigger replies
        return false;
      }
      st.lastId = last.id;
      if (st.busy || st.n >= REPLY_PER_ROUND) return false;
      const bots = match.players.filter((p) => p.isBot && p.isAlive);
      if (!bots.length) return false;
      const named = bots.filter((b) => mentionsName(last.text, b.name));
      const pool = named.length ? named : bots;
      // Not named: only answer questions / the table in general, not every remark.
      if (!named.length && !/[?？]|\b(sói|ai|vote|bỏ phiếu|nghi)\b/i.test(last.text)) return false;
      const bot = pool[Math.floor(Math.random() * pool.length)];
      const view = buildOnlineBotView('chat', room, match, bot);
      view.replyTo = replyFrom(human.name, last.text, bot.name);
      st.busy = true;
      st.n++;
      jobs.push({
        view,
        speaker: { id: `bot_reply_${match.matchId}_${match.round}_${st.n}_${bot.id}`, senderId: bot.id, senderName: bot.name },
        expect: { matchId: match.matchId, round: match.round },
      });
      return false;
    });
    const j = jobs[0];
    if (!j) return;
    void ai
      .decide(j.view, 'online', `${code}:${j.expect.matchId}`)
      .then((d) => {
        if (d && d.kind === 'chat' && d.vi) postLine(code, j.expect, j.speaker, d.vi, d.en, false);
      })
      .finally(() => {
        const st = replyState.get(code);
        if (st) st.busy = false;
      });
  }

  /** Posts held-back scripted day lines one at a time: LLM line if available, else the scripted one. */
  function pumpChat(code: string): void {
    if (chatInflight.has(code)) return;
    let next: NonNullable<OnlineMatchState['botDayLines']>[number] | undefined;
    let view: BotAiView | null = null;
    let expect = { matchId: 0, round: 0 };
    rooms.withLive(code, (room, match) => {
      const line = match.phase === 'day_discussion' ? match.botDayLines?.[0] : undefined;
      if (!line) {
        match.botDayLines = undefined;
        return false;
      }
      next = line;
      expect = { matchId: match.matchId, round: match.round };
      const bot = match.players.find((p) => p.id === line.senderId && p.isAlive);
      if (bot && ai.peek('online')) view = buildOnlineBotView('chat', room, match, bot);
      return false;
    });
    if (!next) return;
    const line = next;
    const post = (vi: string, en: string | undefined) => postLine(code, expect, line, vi, en, true);
    if (!view) {
      post(line.text, line.textEn); // AI off/unavailable for this speaker: classic line, same moment as before
      pumpChat(code);
      return;
    }
    chatInflight.add(code);
    void ai
      .decide(view, 'online', `${code}:${expect.matchId}`)
      .then((d) => (d && d.kind === 'chat' && d.vi ? post(d.vi, d.en) : post(line.text, line.textEn)))
      .finally(() => {
        chatInflight.delete(code);
        pumpChat(code);
      });
  }

  const hooks: BotAiHooks = {
    // Hold scripted lines while config is still loading (undefined after DO hibernation); if AI turns out to be off, pumpChat posts them immediately.
    wantsChat: () => ai.peek('online') !== false,
    busy: (code) => (voteInflight.get(code) ?? 0) > 0,
    poke(code) {
      const self = hooks;
      const matchNow = rooms.getMatchState(code)?.matchId;
      if (matchNow !== undefined && matchByRoom.get(code) !== matchNow) {
        // New match: re-read the admin settings right now instead of trusting a cache from the previous match.
        matchByRoom.set(code, matchNow);
        ai.invalidate();
      }
      // Deferred: poke is called from inside room mutations; never act on a half-updated room.
      queueMicrotask(() => {
        let warming = false;
        rooms.withLive(code, (room, match) => {
          if (match.phase === 'game_over' || match.phase === 'lobby') return false;
          const warmed = ai.warm();
          if (ai.peek('online') === undefined) {
            // Config not loaded yet (cold start / DO wake-up): act as soon as it is, never wait for the next room event.
            warming = true;
            void warmed.then(() => self.poke(code));
            return false;
          }
          forget(code, match.matchId);
          launchNight(code, match, room);
          launchVotes(code, match, room);
          return false;
        });
        if (!warming) {
          pumpChat(code);
          maybeReply(code);
        }
      });
    },
  };
  return hooks;
}

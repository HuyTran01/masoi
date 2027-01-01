// One bot's turn to talk, through the real job code, with a model that writes what the test hands it.
import { newTable, saysOf, type TableJob } from '../game/botTable.ts';
import { runTableJob, type BotRoom, type LiveTable } from '../game/botRun.ts';
import { emptyMinds } from '../game/botMind.ts';
import { parseBotAiDecision, type BotAiView } from '../game/botAi.ts';

export interface Turn {
  /** Another reason to talk than answering. */
  why?: TableJob['why'];
  who: string;
  asker: string;
  asked: string;
  chat?: Array<[string, string]>;
  /** What the model writes, call by call (the last one repeats). */
  write: string[];
  people?: string[];
  table?: ReturnType<typeof newTable>;
  role?: 'villager' | 'werewolf' | 'seer';
  /** The speaker's packmates: what the model writes then goes through the real reading of it. */
  pack?: string[];
  /** Ballots in, voter then target. */
  votes?: Array<[string, string]>;
  /** A line that goes up while this bot is still typing. */
  meanwhile?: [string, string] | Array<[string, string]>;
}

/** The line posted ('' when none) and the views the model was asked with. */
export async function turn(t: Turn) {
  const chat = t.chat ?? [[t.asker, t.asked]];
  const typedOver = (t.meanwhile && (typeof t.meanwhile[0] === 'string' ? [t.meanwhile] : t.meanwhile)) as Array<[string, string]> ?? [];
  const names = [...new Set([t.who, t.asker, ...chat.map((x) => x[0]), ...(t.votes ?? []).flat(), ...(t.pack ?? []), ...typedOver.map((x) => x[0])])];
  const id = (name: string) => `p${names.indexOf(name)}`;
  const posted: string[] = [];
  const asked: BotAiView[] = [];
  let late = 0;
  const live: LiveTable = {
    matchKey: 'm', day: 2, phase: 'day_discussion', endsAt: 0, dayStartedAt: 0, minds: emptyMinds(), table: t.table ?? newTable(),
    seats: names.map((name) => ({ id: id(name), name, alive: true, bot: !(t.people ?? ['Tèo']).includes(name) })),
    votes: (t.votes ?? []).map(([a, b]) => ({ voterId: id(a), targetId: id(b) })), chat: chat.map(([who, text], i) => ({ id: `bot_answer_${i}`, senderId: id(who), text, at: 50_000 + i })),
    view: () => ({ kind: 'chat', lang: 'vi', round: 2, self: { id: id(t.who), name: t.who, roleId: t.role ?? 'villager' }, ...(t.pack ? { pack: [t.who, ...t.pack].map(id) } : {}), players: names.map((name, i) => ({ id: `p${i}`, name, alive: true })), chat: [] }),
    checks: () => undefined, lean: () => undefined, post: (_id, line) => posted.push(line.vi), vote: () => true,
  };
  const room: BotRoom = {
    live: (fn) => fn(live), keep: (fn) => fn(live.minds),
    ask: async (v) => {
      const say = t.write[Math.min(asked.push(v), t.write.length) - 1];
      return t.pack ? parseBotAiDecision(v, JSON.stringify({ say })) : { kind: 'chat', vi: say };
    },
    typing: () => void live.chat.push(...typedOver.map(([who, text], i) => ({ id: `meanwhile_${i}`, senderId: id(who), text, at: 99_000 + i }))), sleep: () => Promise.resolve(), pace: () => 0, now: () => 100_000, rng: () => 0.4, late: () => void late++,
  };
  const human = (t.people ?? ['Tèo']).includes(t.asker);
  const says = human ? saysOf(t.asked) : undefined;
  await runTableJob(room, { at: 0, botId: id(t.who), kind: 'talk', why: t.why ?? { t: 'answer', from: t.asker, text: t.asked, toMe: true, ...(human ? { human: true } : {}), ...(says ? { says } : {}) } });
  return { line: posted[0] ?? '', asked, late };
}

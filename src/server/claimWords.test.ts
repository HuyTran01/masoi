// What a person typed with a claim goes to every head word for word, the night's rule goes with it, and while a person
// waits for an answer the bot is seen typing.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createSoloTable } from '../game/soloTable.ts';
import { buildSoloView, refreshSoloAi } from '../game/soloAi.ts';
import { buildBotAiPrompt, sanitizeBotAiView, type BotAiDecision, type BotAiView } from '../game/botAi.ts';
import { emptyMinds, onSoloTyping, type BotMinds, type BotTyping } from '../game/botMind.ts';
import type { ChatMessage, Player } from '../types/game.ts';

const flush = async () => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r));
};
const RULE = 'Đêm nào các vai cũng ra tay trong cùng đêm đó, sáng ra mới biết ai chết';
// as typed in the match of the night of the report
const CLAIMS = ['Tui là Tiên Tri. Đêm 2 tui soi Hoàng, là Sói', 'tui là tiên tri, đêm 1 soi Ớt không phải sói', 'đêm 3 tui soi Ngân, không phải sói nha', 'tui là tiên tri thiệt, đêm 2 soi Hoàng là sói'];
const NAMES = ['Tuấn Kiệt', 'Minh Hoàng', 'Kim Ngân', 'Mười Ớt', 'Đức Huy'];

type Tab = { messages: ChatMessage[]; asked: BotAiView[]; typing: Array<BotTyping & { at: number }>; run: (seconds: number) => Promise<void>; say: (text: string, extra?: object) => void; minds: BotMinds };
async function solo(answer: (v: BotAiView) => Promise<BotAiDecision | null>, fn: (tab: () => Tab, reload: () => void) => Promise<void>) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ solo: true }))) as typeof fetch;
  await refreshSoloAi(true);
  globalThis.fetch = realFetch;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  const typing: Tab['typing'] = [];
  const off = onSoloTyping((e) => void typing.push({ ...e, at: Date.now() }));
  try {
    const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: i === 1 ? 'werewolf' : 'villager', isAlive: true, isBot: i > 0 })) as unknown as Player[];
    const messages: ChatMessage[] = [];
    const started = Date.now();
    const open = (minds: BotMinds): Tab => {
      const asked: BotAiView[] = [];
      const table = createSoloTable({
        matchId: () => 1, round: () => 4, lang: () => 'vi', phase: () => 'day_discussion' as never, players: () => players, messages: () => messages,
        votes: () => [], brain: () => null, mayorId: () => null, mem: () => undefined, dayStartedAt: () => started, endsAt: () => started + 300_000, minds: () => minds,
        post: (msg) => void messages.push(msg), vote: () => true,
        ask: async (v: BotAiView) => (asked.push(v), answer(v)),
        replyNth: () => 0, act: () => {}, sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
      });
      return {
        messages, asked, typing, minds,
        run: async (seconds) => {
          for (let i = 0; i < seconds * 4; i++) (table.tick(), await flush(), mock.timers.tick(250), await flush());
        },
        say: (text, extra) => void messages.push({ id: `h${messages.length}`, senderId: 'p0', senderName: 'Tuấn Kiệt', text, timestamp: Date.now(), ...extra }),
      };
    };
    let tab = open(emptyMinds());
    // the page is loaded again: the minds come back from the snapshot, the rest is new
    await fn(() => tab, () => (tab = open(JSON.parse(JSON.stringify(tab.minds)))));
  } finally {
    off();
    mock.timers.reset();
  }
}
const prompts = (asked: BotAiView[]) => asked.map((v) => buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(v)))!).user.replace(/[«»]/g, ''));
const quiet = async () => ({ kind: 'chat', quiet: true }) as never;

test('the dead of a night are told with what still reached them that night, by the powers the deck holds', () => {
  const players = NAMES.map((name, i) => ({ id: `p${i}`, name, avatar: '', roleId: 'villager', isAlive: i !== 2, isBot: i > 0 })) as unknown as Player[];
  const ask = (deck: string[]) => {
    const view = buildSoloView('chat', { lang: 'vi', round: 3, bot: players[1], players, messages: [], deck: deck as never, brain: { dawnDeathHistory: [{ round: 3, victimIds: ['p2'] }], voteHistory: [], seerChecksByBot: {} } as never });
    view.turn = { why: 'free' };
    return buildBotAiPrompt(sanitizeBotAiView(JSON.parse(JSON.stringify(view)))!).user.replace(/[«»]/g, '');
  };
  const both = ask(['werewolf', 'seer', 'bodyguard', 'villager']);
  assert.match(both, /Đêm 3 chết: Kim Ngân, sáng ra mới biết; trong chính đêm 3 Kim Ngân vẫn được soi, được che như mọi người\./);
  assert.match(both, /người chết đêm đó vẫn có thể đã được soi, được che, hay đã kịp dùng quyền của mình\./);
  assert.match(ask(['werewolf', 'seer']), /trong chính đêm 3 Kim Ngân vẫn được soi như mọi người\./);
  const none = ask(['werewolf', 'villager']);
  assert.match(none, /Đêm 3 chết: Kim Ngân\.$/m);
  assert.match(none, /người chết đêm đó vẫn có thể đã kịp dùng quyền của mình\./);
});

test('the words of a claim go with it: the last three of the village chat, through a reload', async () => {
  await solo(quiet, async (tab, reload) => {
    for (const line of CLAIMS) (tab().say(line), await tab().run(3));
    tab().say('tui là tiên tri, soi Huy là sói (nói trong hồn ma)', { isGhost: true });
    tab().say('tui là tiên tri, soi Huy là sói (nói trong bầy)', { isWolf: true });
    await tab().run(3);
    const words = `Nguyên văn: ${CLAIMS.slice(1).map((t) => `"${t}"`).join(' / ')}`;
    const check = () => {
      const all = prompts(tab().asked);
      assert.ok(all.length, 'no head was asked');
      const last = all.at(-1)!;
      assert.ok(last.includes(RULE), 'the night rule is missing');
      assert.match(last, /Ngày 4: Tuấn Kiệt tự nhận là Tiên Tri, bảo Minh Hoàng là Sói/);
      assert.ok(last.includes(words), last.split('\n').find((l) => l.includes('tự nhận')) ?? 'no claim line');
      assert.ok(!last.split('\n').find((l) => l.includes('Nguyên văn'))!.includes('nói trong'));
    };
    check();
    reload();
    tab().say('Hoàng nghĩ sao');
    await tab().run(3);
    check();
  });
});

for (const line of ['t nghe', ''])
  test(`Solo: the bot a person names is seen typing within a second, and ${line ? 'its line follows' : 'the dots come down when it stays quiet'}`, async () => {
    await solo(
      (v) => new Promise((r) => setTimeout(() => r((v.self.id === 'p1' && line ? { kind: 'chat', vi: line, en: line } : { kind: 'chat', quiet: true }) as never), 9000)),
      async (tab) => {
        await tab().run(1);
        tab().typing.length = 0;
        const asked = Date.now();
        tab().say('Hoàng nghĩ sao');
        await tab().run(1);
        const up = tab().typing.find((x) => x.playerId === 'p1' && x.ms > 0);
        assert.ok(up && up.at - asked <= 1000, 'no dots within a second');
        assert.ok(!tab().messages.some((m) => m.senderId === 'p1'), 'it had not thought yet');
        await tab().run(15);
        if (line) assert.ok(tab().messages.some((m) => m.senderId === 'p1' && m.text === line));
        else assert.equal(tab().typing.filter((x) => x.playerId === 'p1').at(-1)!.ms, 0);
      },
    );
  });

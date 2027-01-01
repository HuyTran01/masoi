/**
 * Solo: the script (smartAI) decides who claims and what; not one of its sentences reaches the chat. A sentence only a
 * real Seer's script has would name the Seer to anybody who has played a few matches.
 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { emptyMinds, type BotMinds } from '../game/botMind.ts';
import { scriptedLine, shortNames } from '../game/botVoice.ts';
import { personaOf } from '../game/botPersona.ts';
import { parseClaim } from '../game/claims.ts';
import { createSoloTable } from '../game/soloTable.ts';
import { refreshSoloAi } from '../game/soloAi.ts';
import { createAIMatchBrain, generateGallowsDefenseBeat, generateScheduledDiscussionBeats } from '../game/smartAI.ts';
import { buildBotDayDiscussionLines } from '../game/autoGM.ts';
import type { ChatMessage, Player, RoleId } from '../types/game.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const NAMES = ['Cyan', 'Bảo Trâm', 'Minh Khôi', 'Lan Anh', 'Hoàng Nam', 'Tuấn Kiệt', 'Đức Anh', 'Gia Bảo', 'Thảo Vy', 'Quỳnh Anh'];
const DECKS: RoleId[][] = [
  ['villager', 'seer', 'werewolf', 'villager', 'bodyguard', 'witch', 'werewolf', 'villager'],
  ['villager', 'seer', 'werewolf', 'hunter', 'elder', 'witch', 'wolf_pup', 'villager'],
  ['villager', 'seer', 'werewolf', 'tanner', 'traitor', 'witch', 'werewolf', 'hunter', 'bodyguard'],
  ['villager', 'seer', 'werewolf', 'cupid', 'elder', 'bodyguard', 'wolf_pup', 'villager', 'hunter', 'witch'],
];
const STORIES = ['classic_deduction', 'twin_seers', 'wolf_civil_war', 'mayor_coup', 'silent_night_paranoia', 'jester_mindgame'] as const;

const flush = async () => {
  for (let i = 0; i < 20; i++) await null;
};
const lcg = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** A model that answers every question with words of its own, never a script's. */
let said = 0;
const WORDS = ['khoan', 'ủa', 'mà', 'thôi', 'ê', 'nè', 'trời', 'hmm'];
const ABOUT = ['tối qua', 'phiếu kia', 'ghế bên', 'chuyện đó', 'cái vụ này', 'đám im', 'câu vừa rồi', 'lá phiếu đầu', 'người chết', 'ông trưởng làng'];
const HOW = ['nghe lạ ghê', 'tính sao giờ', 'để coi đã', 'ai giải thích đi', 'tui chưa tin', 'có vấn đề à', 'căng rồi đó', 'kỳ thiệt chứ', 'đừng vội nha', 'nói tiếp đi'];
const model = () => `${WORDS[said % 8]} ${ABOUT[(said * 3) % 10]} ${HOW[(said++ * 7) % 10]}`;

interface Day {
  lines: ChatMessage[];
  script: string[];
  claimers: Array<{ id: string; role: RoleId }>;
}

/** One dawn and discussion, then the gallows defence of every claiming role: the wiring App uses. */
async function day(deck: RoleId[], seed: number, o: { ai: boolean; seerIs?: RoleId; fixed?: number; minutes?: number }): Promise<Day> {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 });
  const random = Math.random;
  try {
    mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ solo: o.ai })));
    await refreshSoloAi(true);
    said = 0;
    // `fixed`: one number for every draw, so two worlds that draw a different number of times still compare. Set before
    // the brain: the script's personalities are drawn there, and a test must play the same match every run.
    Math.random = o.fixed === undefined ? lcg(seed + 99) : () => o.fixed!;
    const players = deck.map((roleId, i) => ({ id: `p${i}`, name: NAMES[i], roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
    const round = 1 + (seed % 3);
    const story = STORIES[seed % STORIES.length];
    const brain = createAIMatchBrain(players, story, 'p0');
    const seer = players.find((p) => p.roleId === 'seer')!;
    // odd seeds: the Seer holds a Wolf; even: a clean check
    const looked = players.find((p, i) => i > 1 && (seed % 2 ? p.roleId === 'werewolf' : p.roleId !== 'werewolf' && p.roleId !== 'wolf_pup'))!;
    brain.seerChecksByBot[seer.id] = { [looked.id]: looked.roleId === 'werewolf' ? 'wolf' : 'good' };
    if (o.seerIs) seer.roleId = o.seerIs;
    const beats = generateScheduledDiscussionBeats(brain, { players, round, lang: 'vi', killedNames: [], rng: lcg(seed) });
    const script = beats.map((b) => b.text);

    const messages: ChatMessage[] = [];
    const minds: BotMinds = emptyMinds();
    const dayAt = Date.now();
    const table = createSoloTable({
      matchId: () => 1,
      round: () => round,
      lang: () => 'vi',
      phase: () => 'day_discussion',
      players: () => players,
      messages: () => messages,
      votes: () => [],
      brain: () => brain,
      mayorId: () => null,
      mem: () => undefined,
      dayStartedAt: () => dayAt,
      endsAt: () => dayAt + 600_000,
      minds: () => minds,
      post: (msg) => messages.push(msg),
      vote: () => true,
      ask: (view) => Promise.resolve(view.kind === 'chat' ? { kind: 'chat' as const, vi: model() } : null),
      replyNth: () => 0,
      act: () => {},
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    const run = async (ms: number) => {
      for (let at = 0; at < ms; at += 500) {
        table.tick();
        await flush();
        mock.timers.tick(500);
        await flush();
      }
    };
    table.seeds(beats, 30_000);
    await run((o.minutes ?? 1.5) * 60_000);

    const claimers = beats.filter((b) => b.claimedRole).map((b) => ({ id: b.speakerId, role: b.claimedRole! }));
    for (const leader of players.filter((p) => p.isBot && ['seer', 'hunter', 'elder', 'witch', 'bodyguard'].includes(p.roleId))) {
      const beat = generateGallowsDefenseBeat(brain, { players, votes: [{ voterId: 'p0', targetId: leader.id }], mayorId: null, round, lang: 'vi', rng: lcg(seed + 5) });
      if (!beat) continue;
      script.push(beat.text);
      if (!beat.claimedRole) continue;
      claimers.push({ id: leader.id, role: beat.claimedRole });
      table.seeds([beat], 0);
      await run(10_000);
    }
    return { lines: messages, script, claimers };
  } finally {
    Math.random = random;
    mock.timers.reset();
    mock.restoreAll();
  }
}

/** Pieces only the old script writes: a line holding one came from it, however it was restyled. */
const SCRIPT_ONLY = [/khá đáng tin/i, /thuộc phe Dân/i, /Lịch sử soi/i, /đừng treo tôi —/i, /Tôi nhận vai Tiên Tri để dẫn bàn/i, /Đêm qua tôi (?:đã )?soi/i, /đang âm thầm giữ mạng/i, /phong ấn mất hết/i, /một vai mạnh của Dân/i];

for (const ai of [true, false]) {
  test(`no sentence of the old script reaches the chat, over many decks (AI ${ai ? 'on' : 'off'})`, async () => {
    const leaked: string[] = [];
    let claimed = 0;
    for (const [d, deck] of DECKS.entries()) {
      for (let seed = 1; seed <= 6; seed++) {
        const got = await day(deck, seed + d * 10, { ai });
        const lower = got.lines.map((m) => m.text.toLowerCase());
        for (const text of got.script) if (lower.includes(text.toLowerCase())) leaked.push(text);
        for (const m of got.lines) if (SCRIPT_ONLY.some((re) => re.test(m.text))) leaked.push(m.text);
        claimed += got.lines.filter((m) => m.id.startsWith('bot_claim')).length;
      }
    }
    assert.deepEqual([...new Set(leaked)].slice(0, 6), []);
    // and the claims are still made, in the bots' own turns
    assert.ok(claimed > 15, `${claimed} claims`);
  });
}

test('a Seer turned Villager in the same match: every line before the claim is the same', async () => {
  let compared = 0;
  for (const [d, deck] of DECKS.entries()) {
    for (let seed = 1; seed <= 6; seed++) {
      const fixed = seed / 7;
      const seer = await day(deck, seed + d * 10, { ai: false, fixed });
      const plain = await day(deck, seed + d * 10, { ai: false, seerIs: 'villager', fixed });
      // up to the first claim of either world: a Wolf may bluff where no Seer is, and that is a claim too
      const claimAt = (d: Day) => d.lines.findIndex((m) => m.id.startsWith('bot_claim'));
      const cut = Math.min(...[seer, plain].map((d) => (claimAt(d) < 0 ? d.lines.length : claimAt(d))));
      const words = (d: Day) => d.lines.slice(0, cut).map((m) => `${m.senderId}: ${m.text}`);
      assert.deepEqual(words(plain), words(seer), `deck ${d} seed ${seed}`);
      compared += cut;
    }
  }
  assert.ok(compared > 50, `${compared} lines compared`);
});

test('every canned role claim reads as that claim, in every voice; a canned clean check names the one it cleared', () => {
  const players = NAMES.map((name) => ({ id: name, name }));
  const roles: Array<[RoleId, string]> = [['hunter', 'Thợ Săn'], ['elder', 'Già Làng'], ['witch', 'Phù Thủy'], ['bodyguard', 'Bảo Vệ'], ['seer', 'Tiên Tri']];
  for (const name of NAMES.slice(1).filter((n) => n !== 'Minh Khôi')) {
    for (let i = 0; i < 40; i++) {
      for (const [role, label] of roles) {
        const line = scriptedLine('roleClaim', { persona: personaOf(name), name: label, rng: () => i / 40 }).vi;
        assert.equal(parseClaim(line, name, players).role, role, line);
      }
      const clean = scriptedLine('goodClaim', { persona: personaOf(name), name: shortNames(NAMES).get('Minh Khôi')!, rng: () => i / 40 }).vi;
      const read = parseClaim(clean, name, players);
      assert.deepEqual([read.role, read.goods.includes('Minh Khôi'), read.wolves.length], ['seer', true, 0], clean);
    }
  }
});

test('the Seer in Online too: what the script cannot claim, it does not vouch', () => {
  const players = DECKS[0].map((roleId, i) => ({ id: `p${i}`, name: NAMES[i], roleId, isAlive: true, isBot: i > 0, avatar: '' })) as Player[];
  for (let round = 1; round <= 3; round++) {
    for (const isWerewolf of [false, true]) {
      const lines = buildBotDayDiscussionLines(players, [], 'vi', { playerId: isWerewolf ? 'p2' : 'p3', roleId: isWerewolf ? 'werewolf' : 'villager', isWerewolf }, round);
      assert.deepEqual(lines.filter((l) => l.claim).map((l) => l.text), []);
    }
  }
});

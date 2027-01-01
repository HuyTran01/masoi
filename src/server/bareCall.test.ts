// A name and nothing else is somebody calling: the bot says "what", in its own voice, and no model is asked.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { turn } from './talkRig.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { passGate } from './testGate.ts';
import { plainName } from '../game/botAi.ts';
import { bareCall } from '../game/botAsked.ts';
import { lineFault, samePhrase, shortNames, type LineRules } from '../game/botVoice.ts';
import { PERSONAS } from '../game/botPersona.ts';

// these drive the old scripted table; the bots' own heads are botBrain.test.ts and brainGame.test.ts
process.env.MASOI_BRAIN = 'old';

const names = ['Long', 'Tuấn Kiệt', 'Lan Anh', 'Bảo Trâm'];

test('what is a bare call and what is more than that', () => {
  for (const text of ['Kiệt', 'Kiệt ơi', 'ê Kiệt', '@Kiệt', 'kiet oi', 'Kiệt?', 'Tuấn Kiệt ơiiii', 'ông Kiệt', 'Kiệt đâu', 'Kiệt / Kiệt ơi']) assert.ok(bareCall(text, 'Tuấn Kiệt', names), text);
  for (const text of ['Kiệt sói', 'Kiệt nghi ai', 'treo Kiệt đi', 'sao vote t', 'Trâm ơi', 'ơi', 'Kiệt với Trâm', 'Kiệt đi']) assert.ok(!bareCall(text, 'Tuấn Kiệt', names), text);
});

test('called by name alone, a bot says what, asks no model, and its role changes no word', async () => {
  for (const who of Object.keys(PERSONAS)) {
    const said: string[] = [];
    for (const role of ['villager', 'werewolf', 'seer'] as const) {
      const t = await turn({ who, asker: 'Tèo', asked: `${shortNames([who, 'Tèo']).get(who)} ơi`, write: ['ơi tui đâu có tên trong nhóm này, ai gọi tui vậy'], role });
      // (an aside is the head's own note on what was just said, not the line)
      assert.equal(t.asked.filter((v) => !v.aside).length, 0, `the model was asked for the line: ${who} ${role}`);
      said.push(t.line);
    }
    assert.equal(new Set(said).size, 1, `${who}: ${said.join(' | ')}`);
    assert.ok(said[0] && said[0].split(/\s+/).length <= 5, `${who}: «${said[0]}»`);
  }
});

test('a person calling one bot by name at a real table is answered by that bot, and by nobody else', async () => {
  const real = Math.random;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_700_000_000_000 });
  const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
  try {
    for (const [seed, call] of [[1, (n: string) => n], [2, (n: string) => `${n} ơi`], [3, (n: string) => `@${n}`], [4, (n: string) => `ê ${n}`]] as const) {
      let s = seed * 7919;
      Math.random = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
      const mgr = new RealtimeRoomManager();
      const code = `CALL${seed}`;
      mgr.createOrJoinRoom(code, { id: 'u_a', name: 'Cyan', avatar: '🙂', elo: 1500 }, { villageSize: 9, timerConfig: { nightActionSec: 10, dayDiscussSec: 60, dayVoteSec: 30 } });
      mgr.fillBots(code, 'u_a');
      mgr.botAi = createOnlineBotAi({ ai: { invalidate() {}, noteFallback() {}, peek: () => true, warm: () => Promise.resolve(), chatAllowed: () => true, decide: async () => null } as never, rooms: mgr, onChange() {}, paceMs: (ms) => ms });
      assert.ok(mgr.startMatch(code, 'u_a').ok);
      const m = () => mgr.getMatchState(code)!;
      const chat = () => mgr.getRoom(code)!.chatMessages;
      let at = 0, from = 0, who = '';
      for (let t = 0; t < 200 && (!at || t < at + 12); t++) {
        mock.timers.tick(1000);
        (mgr as any).markHere?.(code, 'u_a');
        mgr.tickRoom(code, Date.now());
        passGate(mgr, code);
        await flush();
        if (!at && m().phase === 'day_discussion' && m().players[0].isAlive) {
          const bot = m().players.filter((p) => p.isAlive && p.isBot)[seed];
          [at, who] = [t + 8, bot.id];
        }
        if (at && t === at) {
          from = chat().length + 1;
          const short = shortNames(m().players.map((p) => plainName(p.name))).get(plainName(m().players.find((p) => p.id === who)!.name))!;
          mgr.postChat(code, { id: `c${seed}`, senderId: 'u_a', senderName: 'Cyan', text: call(short), timestamp: Date.now(), isSystem: false, isGhost: false });
          mgr.botAi.poke(code);
        }
      }
      const replies = chat().slice(from).filter((c) => c.id.startsWith('bot_reply'));
      assert.deepEqual(replies.map((c) => c.senderId), [who], `seed ${seed}: ${replies.map((c) => c.text).join(' / ')}`);
      assert.ok(replies[0].text.split(/\s+/).length <= 5, replies[0].text);
    }
  } finally {
    Math.random = real;
    mock.timers.reset();
  }
});

test('the third to make a point is left unsaid, the second is not', async () => {
  // lines that go up while this bot is still typing, which is how the three of im-12 got past the echo nets
  const dawn: Array<[string, string]> = [['Bảo Trâm', 'ờ, chết hồi nào v']];
  const second = { who: 'Thảo Vy', asker: 'Bảo Trâm', asked: 'ai nói một câu coi', why: { t: 'chat' as const }, meanwhile: dawn, write: ['ủa chết hồi nào v trời, ai ngủ quên vậy ta'] };
  assert.match((await turn(second)).line, /chết hồi nào/);
  const third = { ...second, who: 'Đức Huy', meanwhile: [...dawn, ['Thảo Vy', second.write[0]] as [string, string]], write: ['ai biết chết hồi nào không ta'] };
  assert.equal((await turn(third)).line, '');
  // asked by name: answered all the same
  assert.match((await turn({ ...third, why: undefined, asked: 'Huy đêm qua thấy gì', write: ['tui ngủ, chết hồi nào đâu có hay'] })).line, /chết hồi nào/);
});

test('a line thrown back, and a bot saying it changed its mind, stay', async () => {
  const back = await turn({ who: 'Lan Anh', asker: 'Đức Anh', asked: 'ai nói đi', why: { t: 'chat' }, meanwhile: [['Đức Anh', 't vote bừa thôi, cấn gì đâu']], write: ['t vote bừa là sao, t thấy ông cấn cấn mà'] });
  assert.match(back.line, /vote bừa là sao/);
  const turned = await turn({ who: 'Bảo Trâm', asker: 'Gia Bảo', asked: 'ai nói đi', why: { t: 'chat' }, votes: [['Vy', 'Gia Bảo']], meanwhile: [['Gia Bảo', 'ủa Vy là Tiên Tri hả, em tin Vy'], ['Lan Anh', 'Vy là Tiên Tri thiệt luôn']], write: ['thôi nghi Vy rồi, Vy là Tiên Tri mà'] });
  assert.match(turned.line, /thôi nghi Vy/);
});

test('names, roles and particles are no phrase; a call to close the ballot never counts', () => {
  const names = ['Đức Huy', 'Bảo Trâm', 'Thảo Vy', 'Gia Bảo'];
  const two = (text: string) => [{ who: 'a', text }, { who: 'b', text }];
  assert.ok(samePhrase('ai biết chết hồi nào không ta', two('ờ, chết hồi nào v'), names));
  assert.ok(!samePhrase('ai biết chết hồi nào không ta', [{ who: 'a', text: 'ờ, chết hồi nào v' }, { who: 'a', text: 'chết hồi nào v trời' }], names), 'one person twice is one person');
  assert.ok(!samePhrase('thôi nghi Vy rồi, Vy là Tiên Tri mà', two('Vy là Tiên Tri mà'), names), 'a role is a name');
  assert.ok(!samePhrase('chốt Trâm đi mn ơi', two('thôi chốt Trâm đi mn'), names), 'a call to close the ballot');
  assert.ok(!samePhrase('t nghi Huy', two('t nghi Trâm'), names), 'two words are nothing');
});

test('a line saying its speaker is not in the group is never posted', () => {
  const rules = { recent: [], spoke: [], self: 'Huy' } as unknown as LineRules;
  for (const line of ['ơi tui đâu có tên trong nhóm này, ai gọi tui vậy', 'mình không có trong danh sách mà', 't đâu ở trong bàn này', 'tên em ko có trong nhóm']) assert.equal(lineFault(line, rules), 'boilerplate', line);
  for (const line of ['Vy đâu còn trong bàn nữa', 'tui không nghi ai trong bàn này', 't ko có ý gì trong ván này', 'trong nhóm này ai là sói']) assert.equal(lineFault(line, rules), null, line);
});

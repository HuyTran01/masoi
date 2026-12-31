// A player may be called anything, and a bot may end up sitting under that name: its owner leaves and the bot takes the
// seat, name and all. No name may reach a pattern raw.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { createOnlineBotAi } from './onlineBotAi.ts';
import { startPast } from './testGate.ts';
import { turn } from './talkRig.ts';
import { mentionsName, packVoteWish, replyFrom, retold, type BotAiView } from '../game/botAi.ts';
import { casualNames, inFull, inVoice, lineFault, meant, namesItself, offCourse, ownPronouns, stillOn, styleLine } from '../game/botVoice.ts';
import { bareAsk, stances } from '../game/botTable.ts';
import { aboutIn } from '../game/botRun.ts';
import { askedSeats } from '../game/botAsked.ts';
import { personaOf } from '../game/botPersona.ts';
import { mentionsPlayer, namedSeats } from '../game/autoGM.ts';
import { aboutOnly, parseClaim, selfOnly } from '../game/claims.ts';
import { givesSelfAway } from '../game/wolfTell.ts';

const ODD = ['a(', 'Tí (', ':) )', '[x', '*sao*', 'C++', 'x\\', '?', 'Huy|', '^_^', '((', '🐺🐺', 'a.b', '$&', 'Anh {2'];
const asks = (name: string) => [`${name} sao vote t`, 'sao vote t', `${name} t á?`, 'ai sói?', `vote ${name} đi`, `${name} là tiên tri hả`];

test('an odd name, the bot\'s own or somebody else\'s: every line is still read and answered', async () => {
  for (const name of ODD) {
    for (const asked of asks(name)) {
      const write = [`${name} ừ thì t thấy vậy`, `t nghi ${name} đó, ${name} nói đi`];
      // the bot sits under the odd name, then somebody under it asks a bot
      await turn({ who: name, asker: 'Tèo', asked, write, votes: [[name, 'Tèo']] });
      await turn({ who: 'Vy', asker: name, asked, write, people: [name], votes: [['Vy', name]] });
    }
  }
});

test('Online: the one with the odd name leaves mid-match, a bot plays the seat to the end of the match', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 });
  try {
    let spoke = 0;
    for (const [run, name] of ODD.entries()) {
      let n = 0;
      const ai = {
        invalidate() {}, noteFallback() {}, peek: () => true, warm: async () => {}, chatAllowed: () => true,
        decide: async (v: BotAiView) =>
          v.kind === 'chat' ? { kind: 'chat', vi: [`${name} ừ nghe nè`, `t nghi ${name}`, `vote ${name} đi`, `${v.self.name} đây, sao`][n++ % 4], en: 'ok' } : null,
      };
      const mgr = new RealtimeRoomManager();
      mgr.rng = () => (n % 7) / 7;
      mgr.botAi = createOnlineBotAi({ ai: ai as never, rooms: mgr, onChange() {} });
      const code = `ODD${run}`;
      mgr.createOrJoinRoom(code, { id: 'h', name: 'Tèo', avatar: '🙂', elo: 1500 }, { villageSize: 8 });
      mgr.createOrJoinRoom(code, { id: 'o', name, avatar: '🐺', elo: 1500 });
      mgr.fillBots(code, 'h');
      // (two Wolves: neither is bitten, so both live to see the first day)
      const bots = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => [p.id, 'villager']);
      assert.ok(startPast(mgr, code, 'h', { customRoles: { h: 'werewolf', o: 'werewolf', ...Object.fromEntries(bots) } }).ok);
      const m = () => mgr.getMatchState(code)!;
      const seat = () => m().players.find((p) => p.id === 'o')!;
      assert.ok(seat().name.includes(name), `the seat carries the name: ${seat().name}`);
      let left = false;
      let typed = 0;
      for (let t = 0; t < 1500 && m().phase !== 'game_over'; t++) {
        if (!left && m().phase === 'day_discussion') {
          mgr.leaveRoom(code, 'o');
          left = true;
        }
        if (left && m().phase === 'day_discussion' && t % 4 === 0) {
          const lines = asks(name);
          mgr.postChat(code, { id: `t${run}_${t}`, senderId: 'h', senderName: 'Tèo', text: lines[typed++ % lines.length], timestamp: Date.now(), ...(m().players.find((p) => p.id === 'h')!.isAlive ? {} : { isGhost: true }) });
        }
        for (let i = 0; i < 5; i++) await Promise.resolve();
        mock.timers.tick(2000);
        mgr.tickRoom(code, Date.now());
      }
      assert.equal(m().phase, 'game_over', `${name}: stuck in ${m().phase}`);
      assert.ok(left && typed, `${name}: the leaver never left`);
      spoke += mgr.getRoom(code)!.chatMessages.filter((c) => c.senderId === 'o').length;
      for (const p of mgr.getRoom(code)!.participants) p.connected = false;
    }
    assert.ok(spoke > 0, 'the bot under an odd name never spoke');
  } finally {
    mock.timers.reset();
  }
});

test('every function that is handed a name takes any name', () => {
  for (const name of ODD) {
    const names = [name, 'Vy', `${name} Anh`];
    const players = names.map((n, i) => ({ id: `p${i}`, name: n, isAlive: true, alive: true, bot: true }));
    const line = `${name} ơi t là tiên tri, soi ${name} ra sói, ${name} bảo vote ${name} đi, tha ${name}`;
    const persona = personaOf(name);
    for (const self of [name, `${name} Anh`]) {
      lineFault(line, { recent: [], self, xung: 't', spoke: names, anhs: [self], truth: { names, self, mine: name, voted: [[self, name]], claimed: [], now: [[self, name]] } });
      namesItself(line, { self });
      bareAsk(`${self} t á?`, self);
      mentionsName(line, self, names);
      mentionsPlayer(line, self);
      inVoice(line, self);
      replyFrom('Vy', line, self, names);
      aboutIn(line, players, 'p1');
    }
    casualNames(line, names);
    styleLine(line, persona, names);
    ownPronouns(line, persona, names);
    meant(line, name, names);
    inFull(line, name, names);
    offCourse(line, [name], [`${name} Anh`], ['Vy']);
    stillOn(line, names);
    retold(line, names, name);
    stances(line, players);
    askedSeats(line, players);
    namedSeats(line, names);
    selfOnly(line, 'p1', players);
    aboutOnly(line, players);
    parseClaim(line, 'p1', players);
    packVoteWish([line], players);
    givesSelfAway(line, names, line);
  }
});

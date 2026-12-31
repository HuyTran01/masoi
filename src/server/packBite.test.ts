// "tha X" typed to the pack at night must never get X bitten.
import assert from 'node:assert/strict';
import test from 'node:test';
import { namedPrey, packBiteWish, scriptedWolfReply } from '../game/chatChannels.ts';
import { packVoteWish } from '../game/botAi.ts';
import { fillPackBites } from '../game/autoGM.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { startPast } from './testGate.ts';
import { humanWolfWish } from './onlineMatchEngine.ts';

const P = (name: string, roleId = 'villager') => ({ id: name, name, roleId, isAlive: true, isBot: true }) as never;
const table = ['Minh Khôi', 'Thảo Vy', 'Gia Bảo', 'Lan Anh', 'Tuấn Kiệt', 'Bảo Trâm', 'Quốc Huy', 'Hải Đăng'].map((n) => P(n));
const wish = (line: string, players = table) => packBiteWish([line], players);

test('spared names are never the prey', () => {
  for (const line of ['tha Thảo Vy đi mấy ông', 'tha Vy', 'đừng đụng Thảo Vy nha', 'né Thảo Vy ra, nó đang tin tui', 'khoan cắn Vy', 'đừng có cắn Vy', 'k cắn Vy nha', 'chừa Vy ra', 'dung can vy', 'khoi can vy', 'dung dung Vy', "don't bite Vy", 'spare Vy', 'Vy đừng cắn', 'bỏ qua Vy', 'giữ Vy lại', 'cắn ai cũng được trừ Vy', 'ne vy ra']) {
    assert.deepEqual(wish(line), { target: null, spare: ['Thảo Vy'] }, line);
  }
});

test('a given name is enough after the verb', () => {
  for (const [line, who] of [
    ['cắn Khôi nha', 'Minh Khôi'],
    ['cắn thằng Kiệt', 'Tuấn Kiệt'],
    ['can khoi di', 'Minh Khôi'],
    ['thịt Vy', 'Thảo Vy'],
    ['bite Kiet', 'Tuấn Kiệt'],
    ['xử Tuấn Kiệt đi mấy ông, nó khôn quá', 'Tuấn Kiệt'],
    ['tui chọn Hải Đăng nha', 'Hải Đăng'],
    ['Lan Anh đi mấy ông', 'Lan Anh'],
    ['Minh Khôi tiên tri đó, thịt nó đi', 'Minh Khôi'],
    ['cắn Vy đi anh em', 'Thảo Vy'],
    ['đừng quên cắn Vy', 'Thảo Vy'],
    ['cắn vy', 'Thảo Vy'],
    ['cắn số 2', 'Thảo Vy'],
  ]) assert.equal(wish(line).target, who, line);
});

test('spare and prey in one line, latest word wins, a description is not an order', () => {
  assert.deepEqual(wish('đừng cắn Quốc Huy nha, cắn Thảo Vy đi'), { target: 'Thảo Vy', spare: ['Quốc Huy'] });
  assert.deepEqual(wish('tha Huy cắn Vy đi'), { target: 'Thảo Vy', spare: ['Quốc Huy'] });
  assert.deepEqual(packBiteWish(['cắn Vy', 'thôi tha Vy đi'], table), { target: null, spare: ['Thảo Vy'] });
  assert.deepEqual(packBiteWish(['tha Vy', 'thôi cắn Vy đi'], table), { target: 'Thảo Vy', spare: [] });
  for (const line of ['Thảo Vy là Bảo Vệ đó, cẩn thận', 'cắn Bảo Vệ đi', 'Khôi nói nhiều ghê']) assert.deepEqual(wish(line), { target: null, spare: [] }, line);
  assert.equal(namedPrey('tha Thảo Vy đi', table), null);
});

test('names that are also everyday words', () => {
  const t = ['Dung', 'Minh', 'Đức Anh', 'Chi', 'Vy'].map((n) => P(n));
  assert.deepEqual(wish('dung can Vy', t), { target: null, spare: ['Vy'] });
  assert.deepEqual(wish('đừng cắn Vy', t), { target: null, spare: ['Vy'] });
  assert.equal(wish('cắn Dung', t).target, 'Dung');
  assert.equal(wish('can dung di', t).target, 'Dung');
  assert.equal(wish('minh can Vy', t).target, 'Vy');
  assert.equal(wish('cắn Vy đi minh thấy nó khôn', t).target, 'Vy');
  assert.equal(wish('cắn anh Minh', t).target, 'Minh');
  assert.equal(wish('cắn Vy đi mấy chị', t).target, 'Vy');
  assert.equal(wish('cắn Vy chi cho mệt', t).target, 'Vy');
  assert.equal(wish('anh em cắn đi', t).target, null);
  // the day ballot reads through the same door
  assert.deepEqual(packVoteWish(['dung treo Vy'], t), { target: null, spare: ['Vy'] });
});

test('"đừng tha X" orders X, it does not spare X; by day too', () => {
  for (const line of ['đừng tha Thảo Vy', 'không tha Vy đâu', 'đừng có tha cho Vy', 'khong tha vy', 'dung tha vy', 'đừng chừa Vy', "don't spare Vy", 'không cắn Vy thì cắn ai', 'ko can vy thi can ai', 'chừa ai ra chứ Vy phải cắn', 'tha ai cũng được, cắn Vy']) {
    assert.deepEqual(wish(line), { target: 'Thảo Vy', spare: [] }, line);
  }
  for (const line of ['đừng tha Vy', 'không tha Vy đâu', 'không treo Vy thì treo ai', 'chừa ai ra chứ Vy phải treo']) assert.deepEqual(packVoteWish([line], table), { target: 'Thảo Vy', spare: [] }, line);
  for (const line of ['leave Huy alone', 'not Huy', 'not Quoc Huy']) {
    assert.deepEqual(wish(line), { target: null, spare: ['Quốc Huy'] }, line);
    assert.deepEqual(packVoteWish([line], table), { target: null, spare: ['Quốc Huy'] }, line);
  }
  assert.deepEqual(wish('bite Vy not Huy'), { target: 'Thảo Vy', spare: ['Quốc Huy'] });
  assert.deepEqual(wish('why not bite Huy'), { target: 'Quốc Huy', spare: [] });
  assert.deepEqual(wish('ko cắn Vy nữa, chuyển qua Kiệt'), { target: 'Tuấn Kiệt', spare: ['Thảo Vy'] });
  // at a table with a Dung, untoned "dung" is her name: she is asking to spare
  assert.deepEqual(wish('dung tha vy', [...table, P('Mỹ Dung')]), { target: null, spare: ['Thảo Vy'] });
  assert.deepEqual(wish('đừng tha Vy', [...table, P('Mỹ Dung')]), { target: 'Thảo Vy', spare: [] });
});

test('Solo: the pack never fills a spared seat, the human pick on the board stands', () => {
  const players = [P('me', 'werewolf'), P('w2', 'werewolf'), P('a'), P('b')];
  const o = { frenzy: true, claims: undefined, spare: ['a'] };
  for (let i = 0; i < 20; i++) assert.deepEqual(fillPackBites(players, 'me', {}, o), { wolfTargetId: 'b', secondWolfTargetId: null });
  assert.equal(fillPackBites(players, 'me', { wolfTargetId: 'a' }, o).wolfTargetId, 'a');
});

test('the scripted pack reply agrees to spare and does not propose the spared', () => {
  const vy = table[1] as never;
  for (let i = 0; i < 10; i++) {
    const r = scriptedWolfReply('tha Thảo Vy, đừng cắn', table, vy, () => i / 10);
    assert.ok(!/cắn Thảo Vy/.test(r.vi) && r.vi.includes('Thảo Vy'), r.vi);
  }
});

test('Online: "tha X" in the pack channel keeps the bots off X, typed early in the night too', () => {
  for (let run = 0; run < 12; run++) {
    const mgr = new RealtimeRoomManager();
    const code = `BITE${run}`;
    mgr.createOrJoinRoom(code, { id: 'h', name: 'Huy', avatar: '🐺', elo: 1500 }, { villageSize: 8 });
    mgr.fillBots(code, 'h');
    const bots = mgr.getRoom(code)!.participants.filter((p) => p.isBot).map((p) => p.id);
    const customRoles = Object.fromEntries([['h', 'werewolf'], ...bots.map((id, i) => [id, i === 0 ? 'werewolf' : i === 1 ? 'bodyguard' : 'villager'])]);
    assert.ok(startPast(mgr, code, 'h', { now: 1_700_000_000_000, customRoles }).ok);
    const m = () => mgr.getMatchState(code)!;
    assert.notEqual(m().nightSchedule[m().nightStepIndex].key, 'werewolf', 'the line is typed while the Guard is called');
    const prey = m().players.filter((p) => p.roleId === 'villager');
    const spared = prey.slice(0, -1); // one villager and the Guard are left to bite
    const text = spared.map((p) => `tha ${p.name.replace(/\s*\(Bot\)$/i, '')}`).join(', ');
    assert.ok(mgr.postChat(code, { id: `s${run}`, senderId: 'h', senderName: 'Huy', text, isWolf: true, timestamp: m().phaseStartedAt + 10 }).ok);
    for (let steps = 0; m().nightSchedule[m().nightStepIndex].key !== 'werewolf' && steps < 5; steps++) mgr.tickRoom(code, m().phaseEndsAt + 1);
    mgr.tickRoom(code, m().phaseEndsAt + 1);
    assert.deepEqual(humanWolfWish(m(), mgr.getRoom(code)!.chatMessages).spare.sort(), spared.map((p) => p.id).sort());
    const bitten = m().nightActions.wolfTargetId;
    assert.ok(bitten && !spared.some((p) => p.id === bitten), `run ${run}: bit ${bitten}`);
  }
});

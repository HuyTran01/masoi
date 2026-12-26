import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { canWriteTo, NO_DRAFTS, openChannel, readDraft, returnRefused, joinChat, writeDraft, carryDraft, lastPackLine, followsTalk } from './chatChannels.ts';

const wolf = { isAlive: true, roleId: 'werewolf' as const };
const villager = { isAlive: true, roleId: 'villager' as const };
const dead = { isAlive: false, roleId: 'villager' as const };
const M = 'online:ONL-1:7';

test('a line typed to the pack is not in the village box at dawn', () => {
  const typed = writeDraft(NO_DRAFTS, M, openChannel('wolf', wolf, 'night'), 'cắn số 3');
  assert.equal(readDraft(typed, M, openChannel('wolf', wolf, 'night')), 'cắn số 3');
  // Same render as the phase change: the tab state still says wolf, and the box stays the pack's.
  assert.equal(openChannel('wolf', wolf, 'day_discussion'), 'wolf');
  assert.equal(readDraft(typed, M, 'main'), '');
});

test('typing in one channel keeps the others, and each channel reads only its own', () => {
  const d = writeDraft(writeDraft(NO_DRAFTS, M, 'main', 'chào làng'), M, 'wolf', 'cắn số 3');
  assert.equal(readDraft(d, M, 'main'), 'chào làng');
  assert.equal(readDraft(d, M, 'wolf'), 'cắn số 3');
  assert.equal(readDraft(d, M, 'ghost'), '');
});

test('a refused pack line returns to the pack only, and nowhere once the pack channel closed', () => {
  const lost = { text: 'cắn số 3', isWolf: true };
  const atNight = returnRefused(NO_DRAFTS, M, lost, wolf, 'night');
  assert.equal(readDraft(atNight, M, 'wolf'), 'cắn số 3');
  assert.equal(readDraft(atNight, M, 'main'), '');
  assert.equal(readDraft(returnRefused(NO_DRAFTS, M, lost, wolf, 'day_discussion'), M, 'wolf'), 'cắn số 3');
  assert.equal(readDraft(returnRefused(NO_DRAFTS, M, lost, wolf, 'day_discussion'), M, 'main'), '');
  assert.equal(returnRefused(NO_DRAFTS, M, lost, wolf, 'game_over'), NO_DRAFTS);
  // Words already being typed are not replaced.
  const typing = writeDraft(NO_DRAFTS, M, 'wolf', 'đang gõ');
  assert.equal(returnRefused(typing, M, lost, wolf, 'night'), typing);
});

test('a ghost draft does not follow to the result screen', () => {
  const typed = writeDraft(NO_DRAFTS, M, openChannel('ghost', dead, 'night'), 'tôi biết sói rồi');
  assert.equal(openChannel('ghost', dead, 'game_over'), 'main');
  assert.equal(readDraft(typed, M, openChannel('ghost', dead, 'game_over')), '');
  assert.equal(returnRefused(NO_DRAFTS, M, { text: 'x', isGhost: true }, dead, 'game_over'), NO_DRAFTS);
});

test('a rematch or another room starts with empty boxes', () => {
  const d = writeDraft(NO_DRAFTS, M, 'main', 'ván trước');
  assert.equal(readDraft(d, 'online:ONL-1:8', 'main'), '');
  assert.equal(readDraft(d, 'online:ONL-2:7', 'main'), '');
  // and typing there drops what the old match had
  assert.equal(readDraft(writeDraft(d, 'online:ONL-1:8', 'wolf', 'a'), M, 'main'), '');
});

test('who may write where', () => {
  assert.equal(openChannel('ghost', villager, 'night'), 'main'); // alive again after a rematch
  assert.equal(openChannel('wolf', villager, 'night'), 'main');
  assert.equal(canWriteTo('main', villager, 'night'), false);
  assert.equal(canWriteTo('main', dead, 'day_discussion'), false);
  assert.equal(canWriteTo('main', dead, 'game_over'), true);
  assert.equal(canWriteTo('ghost', dead, 'night'), true);
  assert.equal(canWriteTo('wolf', wolf, 'day_voting'), true);
  assert.equal(canWriteTo('wolf', villager, 'day_voting'), false);
});

test('a rematch keeps only the unsent village line', () => {
  const d = writeDraft(writeDraft(NO_DRAFTS, M, 'main', 'chào làng'), M, 'wolf', 'cắn số 3');
  const next = carryDraft(d, `${M}-2`);
  assert.equal(readDraft(next, `${M}-2`, 'main'), 'chào làng');
  assert.equal(readDraft(next, `${M}-2`, 'wolf'), '');
  assert.equal(carryDraft(writeDraft(NO_DRAFTS, M, 'wolf', 'x'), `${M}-2`), NO_DRAFTS);
});

test('a line marked unsent that comes back from the server did arrive: the mark goes, and no second copy', () => {
  type L = { id: string; text: string; unsent?: boolean };
  const log: L[] = [{ id: 'a', text: 'hi', unsent: true }, { id: 'b', text: 'yo', unsent: true }];
  const arrived: string[] = [];
  const next = joinChat(log, [{ id: 'a', text: 'hi' }, { id: 'c', text: 'new' }] as L[], (m) => arrived.push(m.id));
  assert.deepEqual(next.map((m) => [m.id, Boolean(m.unsent)]), [['a', false], ['b', true], ['c', false]]);
  assert.deepEqual(arrived, ['a']);
  assert.equal(joinChat(next, [{ id: 'c', text: 'new' }]), next, 'nothing new: the same list');
});

// The App half of "a line that did arrive": nothing else goes red if it is dropped.
test('the app keeps the id on a second try and listens for a line that landed', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const retry = app.slice(app.indexOf('const handleRetryMessage'), app.indexOf('const handleSendMessage'));
  assert.match(retry, /const again/);
  assert.doesNotMatch(retry, /const again[^\n]*\bid:/, 'send again makes a new id');
  assert.equal(app.match(/id: messages\.find\(\(m\) => m\.unsent && m\.text === text|const msgId = messages\.find\(\(m\) => m\.unsent && m\.text === text/g)?.length, 2, 'typing the words again makes a new id');
  assert.equal(app.match(/joinChat\(prev, [^;]*landedChatRef\.current\(m\)/g)?.length, 2);
  assert.match(app, /landedChatRef\.current = \(m\) =>/);
});

test('the pack dot follows the last pack line, not how many there are', () => {
  const me = { id: 'w', isAlive: true, roleId: 'werewolf' } as never;
  const line = (id: string, isWolf = true) => ({ id, senderId: 'x', senderName: 'x', text: id, timestamp: 1, isWolf }) as never;
  // the log is capped: a new line pushes one out and the count stands still
  assert.equal(lastPackLine([line('a'), line('b')], me), 'b');
  assert.equal(lastPackLine([line('b'), line('c'), line('d', false)], me), 'c');
  assert.equal(lastPackLine([line('a')], { ...(me as object), roleId: 'villager' } as never), '');
});

test('the pack dot ignores my own line, which a fast clock sorts last', () => {
  const me = { id: 'me', isAlive: true, roleId: 'werewolf' } as never;
  const line = (id: string, senderId: string) => ({ id, senderId, senderName: senderId, text: id, timestamp: 1, isWolf: true }) as never;
  assert.equal(lastPackLine([line('mate', 'w2'), line('mine', 'me')], me), 'mate');
});

test('the waiting-room talk follows new lines only for somebody who is at its end', () => {
  // the talk was 600 tall in a 300 window: at 300 you are at its end, at 0 you are reading up
  const reading = { open: true, newest: 'a', unsent: 1, height: 600 };
  const now = { open: true, newest: 'b', mine: false, unsent: 1 };
  const atEnd = { scrollTop: 300, clientHeight: 300 };
  const up = { scrollTop: 0, clientHeight: 300 };
  assert.equal(followsTalk(now, reading, up), false, 'pulled away from an old line');
  // however many lines came in at once: only where the reader was before them counts
  assert.equal(followsTalk(now, reading, atEnd), true);
  assert.equal(followsTalk(now, reading, { scrollTop: 230, clientHeight: 300 }), true);
  assert.equal(followsTalk({ ...now, mine: true }, reading, up), true);
  assert.equal(followsTalk({ ...now, unsent: 2 }, reading, up), true);
  assert.equal(followsTalk(now, { ...reading, open: false }, up), true);
  // a line dropped while reading up: my older line being newest is no reason to jump
  assert.equal(followsTalk({ ...now, newest: 'a', mine: true, unsent: 0 }, reading, up), false);
});

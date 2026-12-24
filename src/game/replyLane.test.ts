import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { createReplyLane } from './replyLane.ts';

const flush = () => new Promise((r) => setImmediate(r));

test('a burst is answered once, with the newest line, after a quiet spell', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const lane = createReplyLane(1000, (fn, ms) => void setTimeout(fn, ms), 60_000);
    const answered: string[] = [];
    for (const k of ['a', 'b', 'c']) {
      lane.push(k, () => answered.push(k));
      mock.timers.tick(400);
    }
    assert.equal(answered.length, 0);
    mock.timers.tick(1000);
    await flush();
    assert.deepEqual(answered, ['c']);
    lane.push('c', () => answered.push('again'));
    mock.timers.tick(5000);
    assert.deepEqual(answered, ['c'], 'the same line is not answered twice');
  } finally {
    mock.timers.reset();
  }
});

test('lines typed while a bot thinks get one more answer; a failing job never leaves the channel stuck', async () => {
  const lane = createReplyLane(0, () => assert.fail('no quiet spell to wait for'));
  const answered: string[] = [];
  let release!: () => void;
  lane.push('1', () => new Promise<void>((r) => (release = r)).then(() => { answered.push('1'); }));
  lane.push('2', () => answered.push('2'));
  lane.push('3', () => answered.push('3'));
  assert.ok(lane.busy());
  release();
  await flush();
  await flush();
  assert.deepEqual(answered, ['1', '3']);

  const warn = mock.method(console, 'warn', () => {});
  lane.push('4', () => { throw new Error('boom'); });
  await flush();
  await flush();
  lane.push('5', () => answered.push('5'));
  await flush();
  assert.deepEqual(answered, ['1', '3', '5']);
  assert.equal(warn.mock.callCount(), 1);
  warn.mock.restore();
});

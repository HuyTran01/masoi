import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { botSaid, clearTyping, showTyping, typingNow } from './botTyping.ts';

test('dots until the line, the line as a bubble, then nothing; rubbish ignored', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    for (const bad of [null, {}, { playerId: 'a', channel: 'all', ms: 5 }, { playerId: 'a', channel: 'main', ms: 'x' }, { playerId: 1, channel: 'main', ms: 5 }]) showTyping(bad);
    assert.deepEqual(typingNow(), []);
    botSaid('a', 'main', 'no dots, no bubble');
    assert.deepEqual(typingNow(), []);
    showTyping({ playerId: 'a', channel: 'main', ms: 1000 });
    botSaid('a', 'wolf', 'another channel');
    assert.equal(typingNow()[0].said, undefined);
    botSaid('a', 'main', 'ừ');
    assert.equal(typingNow()[0].said, 'ừ');
    mock.timers.tick(6000);
    assert.deepEqual(typingNow(), []);
    // the line leaves on its own: nothing below depends on a clock
    // a line that never comes: off by itself after ms + 800
    showTyping({ playerId: 'b', channel: 'ghost', ms: 1000 });
    mock.timers.tick(1799);
    assert.equal(typingNow().length, 1);
    mock.timers.tick(1);
    assert.deepEqual(typingNow(), []);
    showTyping({ playerId: 'b', channel: 'main', ms: 1e12 });
    clearTyping();
    assert.deepEqual(typingNow(), []);
  } finally {
    mock.timers.reset();
  }
});


const say = (id: string, text: string, msg = `bot_chat_x_${id}`) => {
  showTyping({ playerId: id, channel: 'main', ms: 500 });
  botSaid(id, 'main', text, msg);
};
const lines = () => typingNow().filter((t) => t.said).map((t) => t.said);

/** A phone: one sentence over the table. */
function onPhone(body: (tick: (ms: number) => void) => void) {
  Object.assign(globalThis, { innerWidth: 390, innerHeight: 844 });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    body((ms) => mock.timers.tick(ms));
  } finally {
    clearTyping();
    mock.timers.reset();
    delete (globalThis as { innerWidth?: number }).innerWidth;
    delete (globalThis as { innerHeight?: number }).innerHeight;
  }
}

test('a line stays long enough to read before the next takes its place, longer when it is longer', () => {
  onPhone((tick) => {
    say('a', 'ừ ai thế');
    tick(300);
    say('b', 'một hai ba bốn năm sáu bảy tám chín mười mười hai');
    tick(1699);
    assert.deepEqual(lines(), ['ừ ai thế'], 'two seconds at least');
    tick(1);
    assert.equal(lines()[0]!.startsWith('một'), true);
    say('c', 'thêm câu nữa');
    tick(3400);
    assert.equal(lines()[0]!.startsWith('một'), true, 'twelve words need longer than two seconds');
    tick(200);
    assert.deepEqual(lines(), ['thêm câu nữa']);
  });
});

test('in a burst the answer to a person goes next, and vote calls and ready-made lines are the ones let go', () => {
  onPhone((tick) => {
    say('a', 'câu đầu');
    say('b', 'vote nó đi', 'bot_rally_x_b');
    say('c', 'câu sẵn', 'bot_chat_can_x_c');
    say('d', 'câu thường', 'bot_chat_x_d');
    say('e', 'đáp bạn nè', 'bot_reply_x_e');
    tick(2000);
    assert.deepEqual(lines(), ['đáp bạn nè']);
    tick(2000);
    assert.deepEqual(lines(), ['câu thường']);
    tick(2000);
    assert.deepEqual(lines(), ['câu thường'], 'the other two were more than four seconds old: nothing left to show');
  });
});

test('an answer to a person is never dropped, however long it has to wait', () => {
  onPhone((tick) => {
    for (const id of ['a', 'b', 'c', 'd']) say(id, `đáp ${id}`, `bot_reply_x_${id}`);
    for (const id of ['a', 'b', 'c', 'd']) {
      assert.deepEqual(lines(), [`đáp ${id}`]);
      tick(2000);
    }
  });
});

test('what a player has to read is kept even when ready-made; calls and openers go first', () => {
  onPhone((tick) => {
    const kept = ['bot_reply_x_', 'bot_rv_torn_x_', 'bot_rv_moved_can_x_', 'bot_rv_said_x_', 'bot_claim_can_x_', 'bot_defend_x_'];
    say('z', 'câu đang hiện');
    ['bot_rally_x_', 'bot_rv_shout_x_', 'bot_nudge_can_x_', 'bot_open_can_x_', 'bot_ack_x_', ...kept].forEach((head, i) => say(`p${i}`, head, `${head}${i}`));
    const read: string[] = [];
    for (let i = 0; i < kept.length + 3; i++) {
      tick(2000);
      read.push(...(lines().filter((l) => l !== 'câu đang hiện' && !read.includes(l!)) as string[]));
    }
    assert.deepEqual(read, kept);
  });
});

test('a bot answering a bot waits behind the answer to a person, and goes once it is six seconds behind', () => {
  onPhone((tick) => {
    say('z', 'câu đang hiện');
    say('a', 'bot đáp bot một', 'bot_answer_x_a');
    say('b', 'bot đáp bot hai', 'bot_answer_can_x_b');
    say('c', 'đáp người', 'bot_reply_x_c');
    tick(2000);
    assert.deepEqual(lines(), ['đáp người'], 'the answer to the person first, though it came last');
    tick(2000);
    assert.deepEqual(lines(), ['bot đáp bot một']);
    tick(2000);
    assert.deepEqual(lines(), ['bot đáp bot hai'], 'six seconds behind is still in time');
    say('d', 'đáp bot nữa', 'bot_answer_x_d');
    for (const id of ['e', 'f', 'g', 'h']) say(id, `đáp người ${id}`, `bot_reply_x_${id}`);
    for (let i = 0; i < 6; i++) tick(2000);
    assert.equal(typingNow().some((l) => l.said === 'đáp bot nữa'), false, 'eight seconds of answers to the person: it is let go');
  });
});

test('a head typing again keeps its line until it is read; a new phase empties the queue', () => {
  onPhone((tick) => {
    say('a', 'câu một');
    say('a', 'câu hai');
    assert.deepEqual(lines(), ['câu một']);
    showTyping({ playerId: 'a', channel: 'main', ms: 500 });
    assert.equal(typingNow()[0].said, 'câu một', 'the dots do not wipe it');
    tick(2000);
    assert.deepEqual(lines(), ['câu hai']);
    say('b', 'chờ tới lượt');
    clearTyping();
    tick(10_000);
    assert.deepEqual(typingNow(), []);
  });
});

test('a wider screen holds two sentences at once', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    say('a', 'một');
    say('b', 'hai');
    say('c', 'ba');
    assert.deepEqual(lines(), ['một', 'hai']);
    mock.timers.tick(2000);
    assert.deepEqual(lines(), ['hai', 'ba']);
  } finally {
    clearTyping();
    mock.timers.reset();
  }
});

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

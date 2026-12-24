import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MENU_TEXT } from './i18nMenu.ts';
import { answerForRoom, joinLink, openElsewhere, readJoinCode } from './joinLink.ts';

test('the sent message carries the code to type and a link that reads back to it', () => {
  for (const lang of ['vi', 'en'] as const) {
    const text = MENU_TEXT[lang].shareText('ONL-4276', joinLink('https://ma-soi.example', 'ONL-4276'));
    assert.match(text, / ONL-4276[ :]/);
    const url = new URL(text.split(' ').pop()!);
    assert.equal(url.searchParams.get('join'), 'ONL-4276');
    assert.equal(readJoinCode(url.search), 'ONL-4276');
  }
});

test('a link is read as chat apps leave it', () => {
  assert.equal(readJoinCode('?join=onl-4276'), 'ONL-4276');
  assert.equal(readJoinCode('?join=ONL-4276.&fbclid=abc'), 'ONL-4276');
  assert.equal(readJoinCode('?fbclid=abc&join=ONL-4276%29'), 'ONL-4276');
  assert.equal(readJoinCode('?join=4276'), 'ONL-4276');
  assert.equal(readJoinCode('?join=ab'), 'AB', 'a broken code still reaches the server, which says so');
});

test('no room is read from anything else, and Game Master links keep their own parameters', () => {
  for (const search of ['', '?join=', '?join=%20', '?room=GM-1234', '?gm=GM-1234&join=ONL-4276', '?gmroom=GM-1&join=ONL-2', '?room=GM-1&join=ONL-2']) {
    assert.equal(readJoinCode(search), null, search);
  }
});

test('only a tab sitting in that very room answers for it', async () => {
  const stop = answerForRoom(() => 'ONL-4276');
  try {
    assert.equal(await openElsewhere('ONL-4276', 500), true);
    assert.equal(await openElsewhere('ONL-9999', 50), false);
  } finally {
    stop();
  }
  assert.equal(await openElsewhere('ONL-4276', 50), false, 'a closed tab is silent');
});

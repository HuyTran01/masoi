import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ROLES } from '../game/roles';
import type { RoleId } from '../types/game';
import { RoleCardModal } from './RoleCardModal';

const ids = Object.keys(ROLES) as RoleId[];
const render = (roleId: RoleId, isMidMatch: boolean) =>
  renderToStaticMarkup(
    <RoleCardModal roleId={roleId} playerName="An" isAlive isMidMatch={isMidMatch} lang="vi" onClose={() => {}} />
  );

// A neighbour glancing at a face-down card must learn nothing: same DOM, same classes, same size.
test('face-down role card markup is identical for all 13 roles', () => {
  assert.equal(ids.length, 13);
  const down = ids.map((id) => render(id, false));
  assert.equal(new Set(down).size, 1);
  assert.match(down[0], /data-face="down"/);
  for (const id of ids) assert.ok(!down[0].includes(ROLES[id].name.vi), id);
});

test('face-up role card keeps one box size and names its role', () => {
  const boxes = new Set<string>();
  for (const id of ids) {
    const up = render(id, true);
    assert.ok(up.includes(ROLES[id].name.vi.split(' (')[0]), id);
    boxes.add(/data-testid="role-card"[^>]*class="([^"]*)"/.exec(up)![1]);
  }
  assert.equal(boxes.size, 1);
});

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
  // Only the shared back is mounted: no picture (300x380) and no faction seal.
  assert.match(down[0], /viewBox="0 0 300 500"/);
  assert.ok(!down[0].includes('viewBox="0 0 300 380"') && !down[0].includes('data-faction-seal'));
  for (const id of ids) assert.ok(!down[0].includes(ROLES[id].name.vi), id);
});

test('face-up role card keeps one box size and names its role', () => {
  const boxes = new Set<string>();
  for (const id of ids) {
    const up = render(id, true);
    // Long names keep both parts ("Bán Sói" + "(Kẻ Bị Nguyền)"), nothing is cut.
    for (const part of ROLES[id].name.vi.split(/(?= \()/)) assert.ok(up.includes(part), `${id}: ${part}`);
    assert.ok(up.includes('data-faction-seal'), id);
    boxes.add(/data-testid="role-card"[^>]*class="([^"]*)"/.exec(up)![1]);
  }
  assert.equal(boxes.size, 1);
});

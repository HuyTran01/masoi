import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AGROU_HATS } from '../../../game/agrouMechanics';
import { ROLES } from '../../../game/roles';
import { PlayerPortrait } from '../../PlayerPortrait';
import { buildPuppetGeometry, puppetKey, puppetStyle, triangles } from './puppetGeometry';
import { BUILDS, FACES, HEADS, puppetCosmetics, puppetLook } from './puppetSpec';

const html = (seat: number, avatar: object, alive = true) =>
  renderToStaticMarkup(React.createElement(PlayerPortrait, { seat, avatar, alive, size: 64 }));

test('20 seats give 20 distinct build+hair pairs and every table index exists', () => {
  const looks = Array.from({ length: 20 }, (_, i) => puppetLook(i));
  assert.equal(new Set(looks.map((l) => `${l.build}:${l.hair}`)).size, 20);
  for (const l of looks) assert.ok(BUILDS[l.build] && FACES[l.face] && HEADS[l.head]);
  // the first eight seats must be told apart bare-headed: no two share head + hair
  assert.equal(new Set(looks.slice(0, 8).map((l) => `${l.head}:${l.hair}`)).size, 8);
  assert.equal(FACES.length, 10);
  assert.equal(new Set(looks.map((l) => l.face)).size, 10);
});

test('saved wardrobe ids survive, unknown ones fall back to the seat outfit', () => {
  for (const h of AGROU_HATS) assert.equal(puppetCosmetics(3, { hat: h.id }).hat, h.id);
  assert.equal(puppetCosmetics(3, { hat: 'hack' }).hat, puppetCosmetics(3).hat);
  assert.equal(puppetCosmetics(3, { cloakColor: 0x123456 }).cloakColor, 0x123456);
});

test('portrait never depends on the role (anti-leak)', () => {
  for (let seat = 0; seat < 20; seat++) {
    const outputs = Object.keys(ROLES).map((roleId) => html(seat, { roleId, hat: 'none', cloakColor: 0x2d68a8 }));
    assert.equal(new Set(outputs).size, 1, `seat ${seat}`);
    assert.ok(!Object.keys(ROLES).some((r) => r !== 'villager' && outputs[0].includes(r)));
  }
  assert.notEqual(html(0, {}), html(0, {}, false));
});

test('3D shape ignores the role and stays inside the triangle budget (art bible 1.8)', () => {
  // base puppet + the heaviest hat or hair allowed
  const budget = { high: 3600, normal: 3000, low: 2100 } as const;
  for (const level of ['high', 'normal', 'low'] as const) {
    let worst = 0;
    for (let seat = 0; seat < 20; seat++) {
      for (const hat of AGROU_HATS) {
        const a = puppetStyle(seat, { hat: hat.id, roleId: 'werewolf' } as object);
        const b = puppetStyle(seat, { hat: hat.id, roleId: 'seer' } as object);
        assert.equal(puppetKey(a, level), puppetKey(b, level));
        const g = buildPuppetGeometry(a, level);
        const total = Object.values(g).reduce((sum, geo) => sum + triangles(geo), triangles(g.thigh) + triangles(g.shin));
        worst = Math.max(worst, total);
      }
    }
    assert.ok(worst <= budget[level], `${level}: ${worst}`);
  }
});

test('a geometry rebuilt for another viewer is identical', () => {
  const build = () => buildPuppetGeometry(puppetStyle(7, { hat: 'none' }), 'high');
  assert.deepEqual(build().head.getAttribute('position').array, build().head.getAttribute('position').array);
});

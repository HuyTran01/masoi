import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AGROU_HATS } from '../../../game/agrouMechanics';
import { ROLES } from '../../../game/roles';
import { PlayerPortrait } from '../../PlayerPortrait';
import { BUILDS, FACES, puppetCosmetics, puppetLook } from './puppetSpec';

const html = (seat: number, avatar: object, alive = true) =>
  renderToStaticMarkup(React.createElement(PlayerPortrait, { seat, avatar, alive, size: 64 }));

test('20 seats give 20 distinct build+hair pairs and every table index exists', () => {
  const looks = Array.from({ length: 20 }, (_, i) => puppetLook(i));
  assert.equal(new Set(looks.map((l) => `${l.build}:${l.hair}`)).size, 20);
  for (const l of looks) assert.ok(BUILDS[l.build] && FACES[l.face]);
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

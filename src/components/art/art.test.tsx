import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { ROLES } from '../../game/roles.ts';
import type { RoleId } from '../../types/game.ts';
import { CardBack, FactionSeal, Logo, RoleArt, RoleEmblem } from './index.ts';

const ids = Object.keys(ROLES) as RoleId[];

test('13 distinct faces and emblems, each face <= 12 KB, no ids/gradients/filters', () => {
  const faces = ids.map((r) => renderToStaticMarkup(<RoleArt role={r} />));
  const marks = ids.map((r) => renderToStaticMarkup(<RoleEmblem role={r} />));
  assert.equal(ids.length, 13);
  assert.equal(new Set(faces).size, 13);
  assert.equal(new Set(marks).size, 13);
  for (const [i, svg] of faces.entries()) assert.ok(Buffer.byteLength(svg) <= 12 * 1024, `${ids[i]} ${Buffer.byteLength(svg)} B`);
  for (const svg of [...faces, ...marks]) assert.doesNotMatch(svg, / id=|Gradient|<filter|undefined|NaN/);
  marks.forEach((svg, i) => assert.match(svg, new RegExp(`data-role-emblem="${ids[i]}"`)));
});

test('card back is static and carries no role or faction', () => {
  const back = renderToStaticMarkup(<CardBack label="Thẻ vai đang úp" />);
  assert.equal(back, renderToStaticMarkup(<CardBack label="Thẻ vai đang úp" />));
  for (const r of ids) assert.ok(!back.includes(ROLES[r].color), `${r} colour on the back`);
  assert.doesNotMatch(back, /data-| id=|undefined|NaN/);
});

test('role colours are unique and seals differ by faction', () => {
  assert.equal(new Set(ids.map((r) => ROLES[r].color.toLowerCase())).size, 13);
  const seals = (['villager', 'werewolf', 'neutral'] as const).map((f) => renderToStaticMarkup(<FactionSeal faction={f} />));
  assert.equal(new Set(seals).size, 3);
  assert.match(renderToStaticMarkup(<Logo />), /aria-label="Ma Sói"/);
});

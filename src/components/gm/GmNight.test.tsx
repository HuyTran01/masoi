import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { GmNight } from './GmNight';
import type { Player, RoleId } from '../../types/game';

const player = (id: string, roleId: RoleId, extra: Partial<Player> = {}) => ({ id, name: id, avatar: '🙂', roleId, isAlive: true, ...extra }) as Player;
const step = { id: 'witch', roleId: 'witch' as const, say: 'Phù Thủy dậy đi', note: 'Chỉ tay vào người bị cắn' };
const render = (witch: Partial<Player>, sealed = false) =>
  renderToStaticMarkup(
    <GmNight lang="vi" steps={[step]} index={0} onStep={() => {}} players={[player('wit', 'witch', witch), player('w', 'werewolf'), player('v', 'villager')]}
      actions={{ wolfTargetId: 'v' }} setActions={() => {}} frenzy={false} sealed={sealed} onPlayCallout={() => {}} onToast={() => {}}
      onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
  );

describe('moderator night', () => {
  it('a witch with no bottle left gets her own note, without "point at the victim"', () => {
    const html = render({ hasUsedHeal: true, hasUsedPoison: true });
    assert.match(html, /Cả hai bình đã dùng/);
    assert.doesNotMatch(html, /Chỉ tay vào người bị cắn/);
  });

  it('says the village is sealed on every night step after the Elder was hanged', () => {
    assert.match(render({}, true), /phe Dân mất hết quyền năng/);
    assert.doesNotMatch(render({}), /gm-village-sealed/);
  });
});

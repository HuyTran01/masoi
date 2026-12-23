import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { NightActionConsole } from './NightActionConsole';
import { createCountdown } from './ui/countdown';
import type { AutoGMNightStep } from '../game/autoGM';
import type { Player, RoleId } from '../types/game';

const player = (id: string, roleId: RoleId, extra: Partial<Player> = {}) => ({ id, name: id, avatar: '🙂', roleId, isAlive: true, ...extra }) as Player;

const board = (me: Player, key: string, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    <NightActionConsole
      lang="vi" me={me} players={[me, player('a', 'villager'), player('b', 'villager')]} round={2}
      currentNightStep={{ key, roleId: me.roleId } as AutoGMNightStep} isPlayerAwakeAtNight countdown={createCountdown(30)}
      selectedTargetId={null} secondWolfTargetId={null} dyingWolfVictimIds={['a']} witchHealTargetId={null} witchPoisonTargetId={null}
      seerInspectResult={null} cupidLovers={null} onSelectWitchHealTarget={() => {}} onConfirmNightAction={() => {}}
      onAdvanceBotStep={() => {}} {...extra}
    />,
  );
const primary = (html: string) => html.match(/<button[^>]*data-testid="role-console-confirm-btn"[^>]*>.*?<\/button>/)?.[0] ?? '';

describe('night board', () => {
  it('a witch with both bottles used is told so and can go back to sleep', () => {
    const html = board(player('me', 'witch', { hasUsedHeal: true, hasUsedPoison: true }), 'witch');
    assert.match(html, /Đã hết thuốc/);
    assert.doesNotMatch(html, /Chọn một bình/);
    assert.match(primary(html), /Ngủ tiếp/);
    assert.doesNotMatch(primary(html), / disabled=""/);
  });

  it('a witch with one bottle left still chooses a potion', () => {
    const html = board(player('me', 'witch', { hasUsedHeal: true }), 'witch');
    assert.match(html, /Dùng bình thuốc, hoặc bỏ qua/);
    assert.match(primary(html), /Không dùng/);
  });

  it('a frenzied pack with nobody picked is asked for two', () => {
    const html = board(player('me', 'werewolf'), 'werewolf', { wolfPupFrenzy: true });
    assert.match(html, /Chọn hai người \(0\/2\)<\/span>/);
    assert.doesNotMatch(html, />Chọn một người</);
  });

  it('a ghost is told it is only watching', () => {
    const html = board(player('me', 'villager', { isAlive: false }), 'seer');
    assert.match(html, /Xem tiếp/);
    assert.doesNotMatch(html, /Bỏ qua lượt này/);
  });

  it('the poison bottle is locked on the first night of a table of up to six, and says why', () => {
    const at = (round: number, seats: number) =>
      board(player('me', 'witch'), 'witch', {
        round, dyingWolfVictimIds: [], players: [player('me', 'witch'), ...Array.from({ length: seats - 1 }, (_, i) => player(`v${i}`, 'villager'))],
      });
    const locked = (html: string) => html.includes('Đêm đầu chưa dùng được');
    assert.ok(locked(at(1, 6)), 'no lock on the first night');
    assert.ok(primary(at(1, 6)).includes('Ngủ tiếp'), 'nobody bitten, no poison: nothing to choose');
    for (const open of [at(2, 6), at(1, 7)]) assert.ok(!locked(open) && open.includes('Chạm một người'), 'still locked');
  });
});

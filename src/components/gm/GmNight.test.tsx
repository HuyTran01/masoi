import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { GmNight } from './GmNight';
import { leadingVote } from './GmDay';
import { ring } from './Table';
import { calledName, nameList } from './shared';
import type { Player, RoleId } from '../../types/game';

const player = (id: string, roleId: RoleId, extra: Partial<Player> = {}) => ({ id, name: id, avatar: '🙂', roleId, isAlive: true, ...extra }) as Player;
const step = { id: 'witch', roleId: 'witch' as const, say: 'Phù Thủy dậy đi', note: '' };
const render = (witch: Partial<Player>, sealed = false, round = 2, isFakeCallout = false) =>
  renderToStaticMarkup(
    <GmNight lang="vi" steps={[{ ...step, isFakeCallout }]} index={0} onStep={() => {}} players={[player('wit', 'witch', witch), player('w', 'werewolf'), player('v', 'villager')]}
      actions={{ wolfTargetId: 'v' }} round={round} setActions={() => {}} frenzy={false} sealed={sealed} onPlayCallout={() => {}}
      onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
  );

describe('moderator night', () => {
  it('a witch with no bottle left gets her own note, without "point at the victim"', () => {
    const html = render({ hasUsedHeal: true, hasUsedPoison: true });
    assert.match(html, /Cả hai bình đã dùng/);
    assert.doesNotMatch(html, /Chỉ tay vào người bị cắn/);
    assert.match(render({}), /Chỉ tay vào người bị cắn, chạm họ để cứu. Chạm người khác để đầu độc./);
  });

  it('locks the poison on the first night of a small table', () => {
    assert.match(render({}, false, 1), /Đêm đầu chưa dùng được/);
    assert.doesNotMatch(render({}, false, 2), /Đêm đầu chưa dùng được/);
  });

  it('the move-on button is quiet until a choice is recorded, and a fake call looks the same', () => {
    const button = (actions: object, isFakeCallout = false) =>
      renderToStaticMarkup(
        <GmNight lang="vi" round={1} steps={[{ id: 'seer', roleId: 'seer' as const, say: 's', note: 'n', isFakeCallout }]} index={0} onStep={() => {}} players={[player('v', 'villager')]}
          actions={actions} setActions={() => {}} frenzy={false} onPlayCallout={() => {}} onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
      ).match(/<button[^>]*gm-resolve-night-btn.*?<\/button>/)![0];
    assert.match(button({}), /Không soi ai, trời sáng/);
    assert.equal(button({}), button({}, true));
    assert.match(button({ seerTargetId: 'v' }), /Trời sáng/);
    assert.doesNotMatch(button({ seerTargetId: 'v' }), /Không soi/);
  });

  it('tells why a call is empty after the Elder was hanged, only on such calls', () => {
    assert.match(render({ hasUsedPower: true }, true, 2, true), /phe Dân đã mất quyền/);
    assert.doesNotMatch(render({}, true), /gm-village-sealed/);
    assert.doesNotMatch(render({ hasUsedPower: true }, false, 2, true), /gm-village-sealed/);
  });
});


describe('moderator table', () => {
  it('seats everyone once, clockwise, in the order the names were entered', () => {
    for (let n = 4; n <= 20; n++) {
      for (let row = 2; row <= 6; row++) {
        const { places, top, right, bottom, left } = ring(n, row);
        assert.equal(places.length, n);
        assert.equal(top + right + bottom + left, n);
        assert.equal(new Set(places.map((p) => `${p.edge}${p.k}`)).size, n);
        assert.equal(places[0].edge, 'top');
        assert.ok(left >= 0 && right >= left);
      }
    }
  });

  it('adds the seat number only to names shared by two players', () => {
    const seats = [{ id: 'a', name: 'Hằng' }, { id: 'b', name: 'Lan' }, { id: 'c', name: ' hằng '.normalize('NFD') }];
    assert.equal(calledName('vi', seats, 'a'), 'số 1 Hằng');
    assert.equal(calledName('en', seats, 'c'), `seat 3 ${seats[2].name}`);
    assert.equal(calledName('vi', seats, 'b'), 'Lan');
    assert.equal(calledName('vi', seats, ''), '');
  });

  it('joins the last of several names with "and"', () => {
    assert.equal(nameList('vi', []), '');
    assert.equal(nameList('vi', ['A']), 'A');
    assert.equal(nameList('vi', ['A', 'B']), 'A và B');
    assert.equal(nameList('en', ['A', 'B', 'C']), 'A, B and C');
  });

  it('names a leader only when one seat alone has the most seals', () => {
    assert.equal(leadingVote([]).id, '');
    assert.equal(leadingVote(['a']).id, 'a');
    assert.deepEqual([leadingVote(['a', 'b']).id, leadingVote(['a', 'b']).tie], ['', true]);
    assert.deepEqual([leadingVote(['a', 'b', 'b']).id, leadingVote(['a', 'b', 'b']).best], ['b', 2]);
  });
});

describe('first night with real cards', () => {
  const call = (find: number | undefined, players: Player[], roleId: RoleId = 'werewolf') =>
    renderToStaticMarkup(
      <GmNight lang="vi" round={1} steps={[{ id: roleId, roleId, say: 's', note: '', find }, { id: 'seer', roleId: 'seer' as const, say: 's', note: '' }]} index={0}
        onStep={() => {}} players={players} blind={players.map((p) => p.id)} actions={{}} setActions={() => {}} frenzy={false} onPlayCallout={() => {}}
        onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
    );

  it('will not move on until every holder has been pointed out', () => {
    const html = call(2, [player('a', 'werewolf'), player('b', 'villager'), player('c', 'villager')]);
    assert.match(html, /Chạm 2 ghế vừa mở mắt/);
    assert.match(html, /gm-next-step-btn"[^>]*disabled|disabled=""[^>]*gm-next-step-btn/);
    assert.match(html, />Chạm 1 ghế</);
  });

  it('goes on to the role\'s own action once they are known, and never asks on later nights', () => {
    for (const find of [2, undefined]) {
      const html = call(find, [player('a', 'werewolf'), player('b', 'werewolf'), player('c', 'villager')]);
      assert.doesNotMatch(html, /vừa mở mắt/);
      assert.match(html, /Không cắn ai/);
    }
  });

  it('a role with nothing to do is pointed out and passed on', () => {
    const html = call(1, [player('a', 'elder'), player('b', 'villager')], 'elder');
    assert.match(html, /Chạm lại|Tiếp/);
    assert.doesNotMatch(html, /gm-next-step-btn"[^>]*disabled/);
  });

  it('asks for more, not for all, when some of the pack is already known', () => {
    const players = [player('a', 'wolf_pup'), player('b', 'villager'), player('c', 'villager')];
    const html = call(2, players);
    assert.match(html, />Chạm thêm 2 ghế</);
    assert.match(html, /Chạm thêm 2 ghế vừa mở mắt/);
  });
});

describe("Cupid's call waits for the pair", () => {
  const call = (players: Player[], lovers?: [string, string]) =>
    renderToStaticMarkup(
      <GmNight lang="vi" round={1} steps={[{ id: 'cupid', roleId: 'cupid', say: 's', note: '' }, { id: 'seer', roleId: 'seer', say: 's', note: '' }]} index={0}
        onStep={() => {}} players={players} actions={{ cupidLovers: lovers }} setActions={() => {}} frenzy={false} onPlayCallout={() => {}}
        onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
    );
  const table = [player('a', 'cupid'), player('b', 'villager'), player('c', 'werewolf')];
  const move = (html: string) => html.match(/<button[^>]*gm-next-step-btn[^>]*>[^<]*/)![0];

  it('locks the move on and says how many are left to tap', () => {
    for (const [lovers, label] of [[undefined, 'Chạm 2 người'], [['b', ''], 'Chạm thêm 1 người']] as const) {
      const button = move(call(table, lovers as [string, string] | undefined));
      assert.match(button, /disabled=""/);
      assert.ok(button.endsWith(label), button);
    }
    assert.doesNotMatch(move(call(table, ['b', 'c'])), /disabled=""/);
  });

  it('never locks for a dead or spent Cupid', () => {
    for (const cupid of [{ ...table[0], isAlive: false }, { ...table[0], hasUsedPower: true }])
      assert.doesNotMatch(move(call([cupid, table[1], table[2]])), /disabled=""/);
  });
});

describe('"Fix" after the seats of a call are pointed out', () => {
  const night = (players: Player[], find: number) =>
    renderToStaticMarkup(
      <GmNight lang="vi" round={1} steps={[{ id: 'werewolves', roleId: 'werewolf', say: 's', note: '', find }]} index={0} onStep={() => {}} players={players}
        blind={players.map((p) => p.id)} actions={{}} setActions={() => {}} frenzy={false} onPlayCallout={() => {}} onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
    );

  it('names who was taken, by seat, and offers the way back only once all are in', () => {
    const all = night([player('An', 'werewolf'), player('Binh', 'villager'), player('Chi', 'werewolf')], 2);
    assert.match(all, /Ma Sói: 1\. An, 3\. Chi/);
    assert.match(all, /gm-redo-find-btn/);
    assert.doesNotMatch(night([player('An', 'werewolf'), player('Binh', 'villager'), player('Chi', 'villager')], 2), /gm-redo-find-btn/);
  });
});

describe('nobody picks themselves where Online forbids it', () => {
  const table = [player('wolf', 'werewolf'), player('cub', 'wolf_pup'), player('seer', 'seer'), player('hunter', 'hunter'), player('doppel', 'doppelganger'), player('witch', 'witch'), player('guard', 'bodyguard'), player('cupid', 'cupid')];
  /** Which seats the step's call leaves untappable. */
  const shut = (roleId: RoleId, extra: { actions?: object; isFakeCallout?: boolean; blind?: string[]; find?: number } = {}) => {
    const html = renderToStaticMarkup(
      <GmNight lang="vi" round={2} steps={[{ id: roleId, roleId, say: 's', note: '', isFakeCallout: extra.isFakeCallout, find: extra.find }]} index={0} onStep={() => {}} players={table}
        blind={extra.blind} actions={extra.actions ?? {}} setActions={() => {}} frenzy={false} onPlayCallout={() => {}} onResolve={() => {}} undoCount={0} onUndo={() => {}} />,
    );
    const seats = [...html.matchAll(/<button[^>]*data-seat="(\d+)"[^>]*>/g)];
    assert.equal(seats.length, table.length);
    return seats.filter(([tag]) => tag.includes('disabled')).map((m) => table[Number(m[1]) - 1].id);
  };

  it('shuts the own seat for the Seer, Hunter, Doppelganger and Witch, and the whole pack for the wolves', () => {
    assert.deepEqual(shut('seer'), ['seer']);
    assert.deepEqual(shut('hunter'), ['hunter']);
    assert.deepEqual(shut('doppelganger'), ['doppel']);
    assert.deepEqual(shut('werewolf'), ['wolf', 'cub']);
    assert.deepEqual(shut('witch'), ['witch']);
  });

  it('leaves the Bodyguard and Cupid free to pick themselves, and the bitten Witch free to heal herself', () => {
    assert.deepEqual(shut('bodyguard'), []);
    assert.deepEqual(shut('cupid'), []);
    assert.deepEqual(shut('witch', { actions: { wolfTargetId: 'witch' } }), []);
  });

  it('mutes a fake call whole, so no seat stands out, and a seat found on this call can still be taken back', () => {
    assert.equal(shut('seer', { isFakeCallout: true }).length, table.length);
    assert.deepEqual(shut('seer', { blind: ['seer'], find: 1 }), []);
  });
});

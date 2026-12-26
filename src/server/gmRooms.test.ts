import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { GMRoomManager } from './gmRooms';
import type { RoleId } from '../types/game.ts';
import { createRealtimeAppServer } from './realtimeServer.ts';
import { isVillageName, readsAlike } from '../game/villageNames.ts';

test('GM room virtual_deck mode deals roles and strictly isolates player view (zero-leak)', () => {
  const mgr = new GMRoomManager();
  const created = mgr.syncFromHost('GM-1001', 'host_1', {
    deckMode: 'virtual_deck',
    status: 'setup',
    seats: [
      { id: 'p_1', name: 'An', roleId: 'werewolf', roleSource: 'auto_dealt' },
      { id: 'p_2', name: 'Binh', roleId: 'seer', roleSource: 'auto_dealt' },
      { id: 'p_3', name: 'Chi', roleId: 'witch', roleSource: 'auto_dealt' },
      { id: 'p_4', name: 'Dung', roleId: 'villager', roleSource: 'auto_dealt' },
    ],
  });
  assert.equal(created.ok, true);

  // Player Binh joins during setup -> role is masked to prevent seat-hopping leaks!
  const joinRes = mgr.joinAsPlayer('GM-1001', { id: 'u_binh', name: 'Binh' });
  assert.equal(joinRes.ok, true);
  if (!joinRes.ok) return;

  assert.equal(joinRes.view.mySeat?.name, 'Binh');
  assert.equal(joinRes.view.mySeat?.roleId, null);
  assert.equal(joinRes.view.mySeat?.roleSource, 'unassigned');
  assert.equal(joinRes.view.canSelfInputRole, false);

  // GM starts the match -> Binh now receives strictly their own dealt role ('seer')
  const startRes = mgr.syncFromHost('GM-1001', 'host_1', {
    deckMode: 'virtual_deck',
    status: 'in_match',
    phase: 'night',
    round: 1,
  });
  assert.equal(startRes.ok, true);

  const liveView = mgr.getPlayerView('GM-1001', 'u_binh');
  assert.equal(liveView?.mySeat?.roleId, 'seer');
  assert.equal(liveView?.mySeat?.roleSource, 'auto_dealt');

  // STRICT PRIVACY INVARIANT: player view must NEVER contain other players' roles!
  // The deck names every role in the match, sorted and tied to no seat: everything else must name none.
  const serialized = JSON.stringify({ ...liveView, roleDeck: undefined });
  assert.equal(serialized.includes('werewolf'), false);
  assert.equal(serialized.includes('witch'), false);
  assert.equal(serialized.includes('villager'), false);
  assert.equal(liveView?.openSeats.length, 3);
  assert.equal('roleId' in (liveView?.openSeats[0] || {}), false);

  // In virtual_deck mode, player cannot overwrite their dealt role
  const selfSubmit = mgr.submitSelfRole('GM-1001', 'u_binh', 'werewolf');
  assert.equal(selfSubmit.ok, false);
});

test('GM room physical_cards mode allows player self-input before match and locks once match starts', () => {
  const mgr = new GMRoomManager();
  mgr.syncFromHost('GM-2026', 'host_1', {
    deckMode: 'physical_cards',
    status: 'setup',
    playerCount: 6,
  });

  // Player joins and claims first open seat
  const join1 = mgr.joinAsPlayer('GM-2026', { id: 'u_huy', name: 'Duc Huy' });
  assert.equal(join1.ok, true);
  if (!join1.ok) return;

  assert.equal(join1.view.canSelfInputRole, true);
  assert.equal(join1.view.mySeat?.roleId, null);
  assert.equal(join1.view.mySeat?.roleSource, 'unassigned');

  // Player inputs their physical card (Hunter) before game starts
  const submitRes = mgr.submitSelfRole('GM-2026', 'u_huy', 'hunter');
  assert.equal(submitRes.ok, true);
  if (!submitRes.ok) return;

  assert.equal(submitRes.view.mySeat?.roleId, 'hunter');
  assert.equal(submitRes.view.mySeat?.roleSource, 'self_input');

  // GM sees the self-entered role in host state
  const hostView = mgr.getHostState('GM-2026');
  assert.equal(hostView?.seats[0].name, 'Duc Huy');
  assert.equal(hostView?.seats[0].roleId, 'hunter');
  assert.equal(hostView?.seats[0].roleSource, 'self_input');

  // Another player joins and enters their own card (Werewolf) -> neither can see the other's card
  const join2 = mgr.joinAsPlayer('GM-2026', { id: 'u_my', name: 'Thao My' });
  assert.equal(join2.ok, true);
  const submit2 = mgr.submitSelfRole('GM-2026', 'u_my', 'werewolf');
  assert.equal(submit2.ok, true);
  if (!submit2.ok) return;

  assert.equal(JSON.stringify(submit2.view).includes('hunter'), false);
  const huyView = mgr.getPlayerView('GM-2026', 'u_huy');
  assert.equal(JSON.stringify(huyView).includes('werewolf'), false);

  // GM starts the match -> self-role input is now strictly locked
  mgr.syncFromHost('GM-2026', 'host_1', {
    deckMode: 'physical_cards',
    status: 'in_match',
    phase: 'night',
    round: 1,
  });

  const lateSubmit = mgr.submitSelfRole('GM-2026', 'u_huy', 'seer');
  assert.equal(lateSubmit.ok, false);
  assert.equal(mgr.getPlayerView('GM-2026', 'u_huy')?.canSelfInputRole, false);
});

test('GM host can enter/override role on behalf of any player and sync preserves claimed seats', () => {
  const mgr = new GMRoomManager();
  mgr.syncFromHost('GM-3333', 'host_gm', {
    deckMode: 'physical_cards',
    status: 'setup',
    playerCount: 4,
  });

  const joinRes = mgr.joinAsPlayer('GM-3333', { id: 'u_linh', name: 'Linh' });
  assert.equal(joinRes.ok, true);
  if (!joinRes.ok) return;
  const seatId = joinRes.view.mySeat!.id;

  // GM assigns Witch on behalf of Linh
  const hostState = mgr.getHostState('GM-3333')!;
  const updatedSeats = hostState.seats.map((s) =>
    s.id === seatId ? { ...s, roleId: 'witch' as const, roleSource: 'gm_assigned' as const } : s
  );
  const syncRes = mgr.syncFromHost('GM-3333', 'host_gm', {
    deckMode: 'physical_cards',
    status: 'setup',
    seats: updatedSeats,
  });
  assert.equal(syncRes.ok, true);

  // During setup, gm_assigned role is masked until GM starts the match (prevents setup-time leak)
  const linhSetupView = mgr.getPlayerView('GM-3333', 'u_linh');
  assert.equal(linhSetupView?.mySeat?.roleId, null);
  assert.equal(linhSetupView?.mySeat?.roleSource, 'unassigned');

  // Once GM transitions to in_match, Linh immediately sees Witch and keeps her claimed seat
  assert.equal(
    mgr.syncFromHost('GM-3333', 'host_gm', { status: 'in_match', phase: 'night', round: 1 }).ok,
    true
  );
  const linhView = mgr.getPlayerView('GM-3333', 'u_linh');
  assert.equal(linhView?.mySeat?.roleId, 'witch');
  assert.equal(linhView?.mySeat?.roleSource, 'gm_assigned');
});

test('GM room rejects non-host sync, preserves claimed seats and self_input roles on stale sync, and supports leaveAsPlayer', () => {
  const mgr = new GMRoomManager();
  mgr.syncFromHost('GM-4444', 'gm_owner', {
    deckMode: 'physical_cards',
    status: 'setup',
    playerCount: 4,
  });

  // Non-host attempting to overwrite GM room is strictly rejected
  const hijack = mgr.syncFromHost('GM-4444', 'random_guest', {
    deckMode: 'virtual_deck',
    status: 'setup',
    playerCount: 12,
  });
  assert.equal(hijack.ok, false);

  // Player joins seat #1 and self-inputs Seer
  const joined = mgr.joinAsPlayer('GM-4444', { id: 'p_guest_1', name: 'Minh Anh' });
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  const seatId = joined.view.mySeat!.id;
  const selfRes = mgr.submitSelfRole('GM-4444', 'p_guest_1', 'seer');
  assert.equal(selfRes.ok, true);

  // Host sends a stale sync where claimedByUserId is null and roleId is null -> server must preserve both!
  const staleSync = mgr.syncFromHost('GM-4444', 'gm_owner', {
    deckMode: 'physical_cards',
    status: 'setup',
    seats: [
      { id: seatId, name: 'Minh Anh', roleId: null, roleSource: 'unassigned', claimedByUserId: null },
      { id: 'p_2', name: 'Seat 2', roleId: null, roleSource: 'unassigned', claimedByUserId: null },
      { id: 'p_3', name: 'Seat 3', roleId: null, roleSource: 'unassigned', claimedByUserId: null },
      { id: 'p_4', name: 'Seat 4', roleId: null, roleSource: 'unassigned', claimedByUserId: null },
    ],
  });
  assert.equal(staleSync.ok, true);
  if (staleSync.ok) {
    assert.equal(staleSync.room.seats[0].claimedByUserId, 'p_guest_1');
    assert.equal(staleSync.room.seats[0].roleId, 'seer');
    assert.equal(staleSync.room.seats[0].roleSource, 'self_input');
  }

  // Player leaves -> seat claim is released cleanly
  const left = mgr.leaveAsPlayer('GM-4444', 'p_guest_1');
  assert.equal(left.ok, true);
  if (left.ok) {
    assert.equal(left.room.seats[0].claimedByUserId, null);
  }
  assert.equal(mgr.getPlayerView('GM-4444', 'p_guest_1')?.mySeat, null);
});

test('[QA Regression] BUG-05: GM resetMatch bumps matchId and preserves claimed seats & names for next match', () => {
  const mgr = new GMRoomManager();
  mgr.syncFromHost('GM-5555', 'gm_host_1', {
    deckMode: 'virtual_deck',
    status: 'setup',
    seats: [
      { id: 'p_1', name: 'Ghế #1', roleId: 'werewolf', roleSource: 'auto_dealt' },
      { id: 'p_2', name: 'Ghế #2', roleId: 'seer', roleSource: 'auto_dealt' },
      { id: 'p_3', name: 'Ghế #3', roleId: 'villager', roleSource: 'auto_dealt' },
      { id: 'p_4', name: 'Ghế #4', roleId: 'villager', roleSource: 'auto_dealt' },
    ],
  });

  const joinRes = mgr.joinAsPlayer('GM-5555', { id: 'u_khanh', name: 'Khánh Vy' });
  assert.equal(joinRes.ok, true);
  if (!joinRes.ok) return;
  const initialMatchId = joinRes.view.matchId;
  assert.equal(typeof initialMatchId, 'string');
  assert.ok(initialMatchId.length > 0);

  const resetRes = mgr.syncFromHost('GM-5555', 'gm_host_1', {
    deckMode: 'virtual_deck',
    status: 'setup',
    phase: 'setup',
    round: 1,
    resetMatch: true,
    seats: [
      { id: 'p_1', name: 'Khánh Vy', roleId: 'witch', roleSource: 'auto_dealt', isAlive: true },
      { id: 'p_2', name: 'Ghế #2', roleId: 'werewolf', roleSource: 'auto_dealt', isAlive: true },
      { id: 'p_3', name: 'Ghế #3', roleId: 'villager', roleSource: 'auto_dealt', isAlive: true },
      { id: 'p_4', name: 'Ghế #4', roleId: 'seer', roleSource: 'auto_dealt', isAlive: true },
    ],
  });
  assert.equal(resetRes.ok, true);
  if (!resetRes.ok) return;
  assert.notEqual(resetRes.room.matchId, initialMatchId);

  const nextSetupView = mgr.getPlayerView('GM-5555', 'u_khanh');
  assert.equal(nextSetupView?.matchId, resetRes.room.matchId);
  assert.equal(nextSetupView?.mySeat?.name, 'Khánh Vy');
  assert.equal(nextSetupView?.mySeat?.roleId, null);
  assert.equal(nextSetupView?.mySeat?.isAlive, true);

  // Starting the rematch reveals the newly dealt role ('witch')
  assert.equal(
    mgr.syncFromHost('GM-5555', 'gm_host_1', { status: 'in_match', phase: 'night', round: 1 }).ok,
    true
  );
  const nextView = mgr.getPlayerView('GM-5555', 'u_khanh');
  assert.equal(nextView?.mySeat?.roleId, 'witch');
  assert.equal(nextView?.mySeat?.isAlive, true);
});

test('GMRoomManager issues and verifies hostSecret/playerToken without leaking them, and preserves elderLives on sync', () => {
  const mgr = new GMRoomManager();
  const created = mgr.syncFromHost('GM-6666', 'host_secret_owner', {
    deckMode: 'virtual_deck',
    status: 'in_match',
    phase: 'night',
    round: 1,
    seats: [
      { id: 'p_1', name: 'Già Làng', roleId: 'elder', roleSource: 'auto_dealt', elderLives: 1 },
      { id: 'p_2', name: 'Sói', roleId: 'werewolf', roleSource: 'auto_dealt' },
      { id: 'p_3', name: 'Dân 1', roleId: 'villager', roleSource: 'auto_dealt' },
      { id: 'p_4', name: 'Dân 2', roleId: 'villager', roleSource: 'auto_dealt' },
    ],
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const secret = created.hostSecret;
  assert.equal(typeof secret, 'string');
  assert.equal(secret.length, 32);
  assert.equal(mgr.verifyHostSecret('GM-6666', secret), true);
  assert.equal(mgr.verifyHostSecret('GM-6666', 'wrong_secret'), false);
  assert.equal(mgr.verifyHostSecret('GM-6666', undefined), false);

  // Sync with wrong hostSecret rejected even with matching hostId
  const badSync = mgr.syncFromHost(
    'GM-6666',
    'host_secret_owner',
    { round: 2 },
    '0'.repeat(32)
  );
  assert.equal(badSync.ok, false);

  // Sync without elderLives preserves elderLives = 1 when !resetMatch
  const nextSync = mgr.syncFromHost(
    'GM-6666',
    'host_secret_owner',
    {
      status: 'in_match',
      round: 2,
      seats: [
        { id: 'p_1', name: 'Già Làng', roleId: 'elder', roleSource: 'auto_dealt' },
        { id: 'p_2', name: 'Sói', roleId: 'werewolf', roleSource: 'auto_dealt' },
        { id: 'p_3', name: 'Dân 1', roleId: 'villager', roleSource: 'auto_dealt' },
        { id: 'p_4', name: 'Dân 2', roleId: 'villager', roleSource: 'auto_dealt' },
      ],
    },
    secret
  );
  assert.equal(nextSync.ok, true);
  if (!nextSync.ok) return;
  assert.equal(nextSync.room.seats[0].elderLives, 1);

  // Explicit resetMatch restores elderLives back to 2
  const resetSync = mgr.syncFromHost(
    'GM-6666',
    'host_secret_owner',
    {
      resetMatch: true,
      seats: [
        { id: 'p_1', name: 'Già Làng', roleId: 'elder', roleSource: 'auto_dealt' },
        { id: 'p_2', name: 'Sói', roleId: 'werewolf', roleSource: 'auto_dealt' },
        { id: 'p_3', name: 'Dân 1', roleId: 'villager', roleSource: 'auto_dealt' },
        { id: 'p_4', name: 'Dân 2', roleId: 'villager', roleSource: 'auto_dealt' },
      ],
    },
    secret
  );
  assert.equal(resetSync.ok, true);
  if (resetSync.ok) {
    assert.equal(resetSync.room.seats[0].elderLives, 2);
  }

  // Player token issuance, verification, idempotent reconnect reuse, and zero leakage
  const join1 = mgr.joinAsPlayer('GM-6666', { id: 'u_elder', name: 'Già Làng' });
  assert.equal(join1.ok, true);
  if (!join1.ok) return;
  const token = join1.playerToken;
  assert.equal(typeof token, 'string');
  assert.equal(token.length, 24);
  assert.equal(mgr.hasPlayerToken('GM-6666', 'u_elder'), true);
  assert.equal(mgr.verifyPlayerToken('GM-6666', 'u_elder', token), true);
  assert.equal(mgr.verifyPlayerToken('GM-6666', 'u_elder', 'bad_token'), false);

  const reconnNoToken = mgr.joinAsPlayer('GM-6666', { id: 'u_elder', name: 'Già Làng' });
  assert.equal(reconnNoToken.ok, false);

  const reconn = mgr.joinAsPlayer(
    'GM-6666',
    { id: 'u_elder', name: 'Già Làng' },
    { playerToken: token }
  );
  assert.equal(reconn.ok, true);
  if (reconn.ok) {
    assert.equal(reconn.playerToken, token);
  }

  // Secrets must NEVER leak into host state, player view, or room summaries
  assert.equal(JSON.stringify(mgr.getHostState('GM-6666')).includes(secret), false);
  assert.equal(JSON.stringify(mgr.getHostState('GM-6666')).includes(token), false);
  assert.equal(JSON.stringify(mgr.getPlayerView('GM-6666', 'u_elder')).includes(secret), false);
  assert.equal(JSON.stringify(mgr.getPlayerView('GM-6666', 'u_elder')).includes(token), false);
  assert.equal(JSON.stringify(mgr.listRooms()).includes(secret), false);

  // Leave clears issued player token
  mgr.leaveAsPlayer('GM-6666', 'u_elder');
  assert.equal(mgr.hasPlayerToken('GM-6666', 'u_elder'), false);
});

test('[Wave 3] Real HTTP multi-client GM Room flow: host sync, player join with tokens, anti-hijack 403, duplicate seat block & rematch redeal', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'masoi-gm-w3-'));
  const srv = await createRealtimeAppServer({
    port: 0,
    host: '127.0.0.1',
    accountsDbPath: path.join(tmpDir, 'accounts.json'),
    enableSnapshots: false,
    attachVite: false,
    quiet: true,
  });

  try {
    // 1. Host creates GM room via HTTP sync
    const syncRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        hostId: 'gm_host',
        deckMode: 'virtual_deck',
        status: 'setup',
        seats: [
          { id: 'p_1', name: 'Alice', roleId: 'seer', roleSource: 'auto_dealt' },
          { id: 'p_2', name: 'Bob', roleId: 'werewolf', roleSource: 'auto_dealt' },
          { id: 'p_3', name: 'Carol', roleId: 'villager', roleSource: 'auto_dealt' },
          { id: 'p_4', name: 'Dave', roleId: 'villager', roleSource: 'auto_dealt' },
        ],
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncJson = (await syncRes.json()) as { ok: boolean; hostSecret: string; room: { matchId: string } };
    assert.equal(syncJson.ok, true);
    const hostSecret = syncJson.hostSecret;
    const initialMatchId = syncJson.room.matchId;

    // 2. Hijacker trying to overwrite GM room with wrong hostSecret gets 403
    const hijackRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gm-host-secret': 'wrong_secret' },
      body: JSON.stringify({ hostId: 'gm_host', round: 99 }),
    });
    assert.equal(hijackRes.status, 403);

    // 3. Player 1 joins seat p_1 during setup -> receives token; role is masked until match starts
    const p1Res = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: { id: 'u_alice', name: 'Alice' }, seatId: 'p_1' }),
    });
    assert.equal(p1Res.status, 200);
    const p1Json = (await p1Res.json()) as { ok: boolean; playerToken: string; view: { mySeat: { roleId: string | null } } };
    assert.equal(p1Json.view.mySeat.roleId, null);
    assert.equal(JSON.stringify(p1Json.view).includes('werewolf'), false);

    // 4. Player 2 trying to steal p_1 gets rejected (400)
    const stealRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: { id: 'u_bob', name: 'Bob' }, seatId: 'p_1' }),
    });
    assert.equal(stealRes.status, 400);

    // 5. Player 2 joins seat p_2 cleanly, then GM starts match -> Alice sees strictly 'seer'
    const p2Res = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ user: { id: 'u_bob', name: 'Bob' }, seatId: 'p_2' }),
    });
    assert.equal(p2Res.status, 200);

    const startRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gm-host-secret': hostSecret },
      body: JSON.stringify({ hostId: 'gm_host', status: 'in_match', phase: 'night', round: 1 }),
    });
    assert.equal(startRes.status, 200);

    const p1LiveRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/player/u_alice`, {
      headers: { 'x-gm-player-token': p1Json.playerToken },
    });
    assert.equal(p1LiveRes.status, 200);
    const p1LiveJson = (await p1LiveRes.json()) as { view: { mySeat: { roleId: string } } };
    assert.equal(p1LiveJson.view.mySeat.roleId, 'seer');
    assert.equal(JSON.stringify({ ...p1LiveJson.view, roleDeck: undefined }).includes('werewolf'), false);

    // 6. Rematch redeal via hostSecret updates matchId, resets to setup (masked), then in_match reveals 'witch'
    const redealRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gm-host-secret': hostSecret },
      body: JSON.stringify({
        hostId: 'gm_host',
        resetMatch: true,
        seats: [
          { id: 'p_1', name: 'Alice', roleId: 'witch', roleSource: 'auto_dealt' },
          { id: 'p_2', name: 'Bob', roleId: 'bodyguard', roleSource: 'auto_dealt' },
          { id: 'p_3', name: 'Carol', roleId: 'werewolf', roleSource: 'auto_dealt' },
          { id: 'p_4', name: 'Dave', roleId: 'villager', roleSource: 'auto_dealt' },
        ],
      }),
    });
    assert.equal(redealRes.status, 200);
    const redealJson = (await redealRes.json()) as { room: { matchId: string } };
    assert.notEqual(redealJson.room.matchId, initialMatchId);

    const pollSetupRes = await fetch(
      `${srv.baseUrl}/api/gm-rooms/GMLIVE/player/u_alice`,
      { headers: { 'x-gm-player-token': p1Json.playerToken } }
    );
    assert.equal(pollSetupRes.status, 200);
    const pollSetupJson = (await pollSetupRes.json()) as { view: { matchId: string; mySeat: { roleId: string | null } } };
    assert.equal(pollSetupJson.view.matchId, redealJson.room.matchId);
    assert.equal(pollSetupJson.view.mySeat.roleId, null);

    const startRematchRes = await fetch(`${srv.baseUrl}/api/gm-rooms/GMLIVE/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-gm-host-secret': hostSecret },
      body: JSON.stringify({ hostId: 'gm_host', status: 'in_match', phase: 'night', round: 1 }),
    });
    assert.equal(startRematchRes.status, 200);

    // Alice polls player state with her playerToken -> sees updated role 'witch' and new matchId
    const pollRes = await fetch(
      `${srv.baseUrl}/api/gm-rooms/GMLIVE/player/u_alice`,
      { headers: { 'x-gm-player-token': p1Json.playerToken } }
    );
    assert.equal(pollRes.status, 200);
    const pollJson = (await pollRes.json()) as { view: { matchId: string; mySeat: { roleId: string } } };
    assert.equal(pollJson.view.matchId, redealJson.room.matchId);
    assert.equal(pollJson.view.mySeat.roleId, 'witch');
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('[GM-LEAK-1] setup masks virtual_deck & gm_assigned roles against seat-hopping/leave-rejoin, keeps self_input, locks in_match join/leave, hides in_match from listRooms', () => {
  const mgr = new GMRoomManager();
  mgr.syncFromHost('GM-LEAK1', 'host_1', {
    deckMode: 'virtual_deck',
    status: 'setup',
    seats: [
      { id: 'p_1', name: 'Seat 1', roleId: 'werewolf', roleSource: 'auto_dealt' },
      { id: 'p_2', name: 'Seat 2', roleId: 'seer', roleSource: 'auto_dealt' },
      { id: 'p_3', name: 'Seat 3', roleId: 'witch', roleSource: 'auto_dealt' },
      { id: 'p_4', name: 'Seat 4', roleId: 'villager', roleSource: 'auto_dealt' },
    ],
  });

  // Visible in listRooms() while in setup
  assert.equal(mgr.listRooms().length, 1);

  // Seat-hopping across p_1 -> p_2 -> leave -> rejoin p_3 yields null roleId every time in setup
  const j1 = mgr.joinAsPlayer('GM-LEAK1', { id: 'u_hopper', name: 'Hopper' }, { seatId: 'p_1' });
  assert.equal(j1.ok, true);
  if (!j1.ok) return;
  assert.equal(j1.view.mySeat?.roleId, null);
  assert.equal(j1.view.mySeat?.roleSource, 'unassigned');

  const hop2 = mgr.joinAsPlayer(
    'GM-LEAK1',
    { id: 'u_hopper', name: 'Hopper' },
    { seatId: 'p_2', playerToken: j1.playerToken }
  );
  assert.equal(hop2.ok, true);
  if (!hop2.ok) return;
  assert.equal(hop2.view.mySeat?.id, 'p_2');
  assert.equal(hop2.view.mySeat?.roleId, null);
  assert.equal(hop2.view.mySeat?.roleSource, 'unassigned');

  assert.equal(mgr.leaveAsPlayer('GM-LEAK1', 'u_hopper').ok, true);
  const j3 = mgr.joinAsPlayer('GM-LEAK1', { id: 'u_hopper', name: 'Hopper' }, { seatId: 'p_3' });
  assert.equal(j3.ok, true);
  if (!j3.ok) return;
  assert.equal(j3.view.mySeat?.roleId, null);

  // Transition to in_match: listRooms() hides it, claimed player sees own role, new claims & leave are rejected!
  assert.equal(
    mgr.syncFromHost('GM-LEAK1', 'host_1', { status: 'in_match', phase: 'night', round: 1 }).ok,
    true
  );
  assert.equal(mgr.listRooms().length, 0);

  const reconn = mgr.joinAsPlayer(
    'GM-LEAK1',
    { id: 'u_hopper', name: 'Hopper' },
    { playerToken: j3.playerToken }
  );
  assert.equal(reconn.ok, true);
  if (!reconn.ok) return;
  assert.equal(reconn.view.mySeat?.roleId, 'witch');

  // New device trying to claim unclaimed seat p_1 mid-match is strictly rejected
  const lateJoin = mgr.joinAsPlayer('GM-LEAK1', { id: 'u_snooper', name: 'Snooper' }, { seatId: 'p_1' });
  assert.equal(lateJoin.ok, false);
  const lateAutoJoin = mgr.joinAsPlayer('GM-LEAK1', { id: 'u_snooper2', name: 'Snooper2' });
  assert.equal(lateAutoJoin.ok, false);

  // Leaving mid-match is strictly rejected and preserves claim
  const midLeave = mgr.leaveAsPlayer('GM-LEAK1', 'u_hopper');
  assert.equal(midLeave.ok, false);
  assert.equal(mgr.getPlayerView('GM-LEAK1', 'u_hopper')?.mySeat?.id, 'p_3');

  // physical_cards mode: self_input stays visible during setup, gm_assigned is masked until in_match
  mgr.syncFromHost('GM-PHYS1', 'host_2', {
    deckMode: 'physical_cards',
    status: 'setup',
    seats: [
      { id: 'p_1', name: 'Self', roleId: null, roleSource: 'unassigned' },
      { id: 'p_2', name: 'Assigned', roleId: 'werewolf', roleSource: 'gm_assigned' },
      { id: 'p_3', name: 'S3', roleId: null, roleSource: 'unassigned' },
      { id: 'p_4', name: 'S4', roleId: null, roleSource: 'unassigned' },
    ],
  });
  const jp1 = mgr.joinAsPlayer('GM-PHYS1', { id: 'u_self', name: 'Self' }, { seatId: 'p_1' });
  const jp2 = mgr.joinAsPlayer('GM-PHYS1', { id: 'u_assigned', name: 'Assigned' }, { seatId: 'p_2' });
  assert.equal(jp1.ok, true);
  assert.equal(jp2.ok, true);
  if (!jp2.ok) return;
  assert.equal(jp2.view.mySeat?.roleId, null);
  assert.equal(jp2.view.mySeat?.roleSource, 'unassigned');

  const selfIn = mgr.submitSelfRole('GM-PHYS1', 'u_self', 'hunter');
  assert.equal(selfIn.ok, true);
  if (selfIn.ok) {
    assert.equal(selfIn.view.mySeat?.roleId, 'hunter');
    assert.equal(selfIn.view.mySeat?.roleSource, 'self_input');
  }

  assert.equal(mgr.syncFromHost('GM-PHYS1', 'host_2', { status: 'in_match', phase: 'night' }).ok, true);
  assert.equal(mgr.getPlayerView('GM-PHYS1', 'u_assigned')?.mySeat?.roleId, 'werewolf');
  assert.equal(mgr.getPlayerView('GM-PHYS1', 'u_assigned')?.mySeat?.roleSource, 'gm_assigned');
});


test('GM room: no mid-game setup, result, vacated self_input wipe, releaseClaim', () => {
  const mgr = new GMRoomManager();
  const seats = ['a', 'b', 'c', 'd'].map((n, i) => ({ id: `p_${i + 1}`, name: n, roleId: null, roleSource: 'unassigned' as const }));
  mgr.syncFromHost('GM-T1', 'h', { deckMode: 'physical_cards', status: 'setup', seats });
  const j1 = mgr.joinAsPlayer('GM-T1', { id: 'u1', name: 'a' }, { seatId: 'p_1' });
  const tok = j1.ok ? j1.playerToken : '';
  mgr.submitSelfRole('GM-T1', 'u1', 'hunter');
  // seat change wipes the vacated self_input role
  mgr.joinAsPlayer('GM-T1', { id: 'u1', name: 'a' }, { seatId: 'p_2', playerToken: tok });
  assert.equal(mgr.getHostState('GM-T1')!.seats[0].roleId, null);
  mgr.submitSelfRole('GM-T1', 'u1', 'seer');
  assert.equal(mgr.syncFromHost('GM-T1', 'h', { status: 'in_match', phase: 'night' }).ok, true);
  // setup rejected mid-match, allowed with resetMatch
  const bad = mgr.syncFromHost('GM-T1', 'h', { status: 'setup' });
  assert.equal(bad.ok, false);
  assert.equal(mgr.getHostState('GM-T1')!.status, 'in_match');
  // leave blocked until result set
  assert.equal(mgr.leaveAsPlayer('GM-T1', 'u1').ok, false);
  mgr.syncFromHost('GM-T1', 'h', { status: 'in_match', result: 'draw' });
  assert.equal(mgr.getPlayerView('GM-T1', 'u1')?.result, 'draw');
  assert.equal(mgr.leaveAsPlayer('GM-T1', 'u1').ok, true);
  assert.equal(mgr.getHostState('GM-T1')!.seats[1].roleId, null);
  // reset clears result
  assert.equal(mgr.syncFromHost('GM-T1', 'h', { status: 'setup', resetMatch: true }).ok, true);
  assert.equal(mgr.getHostState('GM-T1')!.result, null);
  // releaseClaim clears claim + token
  mgr.joinAsPlayer('GM-T1', { id: 'u2', name: 'b' }, { seatId: 'p_3' });
  mgr.syncFromHost('GM-T1', 'h', { seats: seats.map((s) => (s.id === 'p_3' ? { ...s, releaseClaim: true } : s)) });
  assert.equal(mgr.getHostState('GM-T1')!.seats[2].claimedByUserId, null);
  assert.equal(mgr.hasPlayerToken('GM-T1', 'u2'), false);
});

test('GM room: a phone taken off its seat learns that seat, and nothing else, until it joins again', () => {
  const mgr = new GMRoomManager();
  const seats = ['a', 'b', 'c', 'd', 'e'].map((n, i) => ({ id: `p_${i + 1}`, name: n, roleId: 'villager' as const, roleSource: 'auto_dealt' as const }));
  mgr.syncFromHost('GM-R1', 'h', { status: 'setup', seats });
  const join = (id: string, seatId: string, playerToken?: string) => mgr.joinAsPlayer('GM-R1', { id, name: id }, { seatId, playerToken });
  const token = (r: ReturnType<typeof join>) => (r.ok ? r.playerToken : '');
  const one = token(join('u1', 'p_1'));
  const five = token(join('u5', 'p_5'));

  mgr.syncFromHost('GM-R1', 'h', { seats: seats.map((s) => (s.id === 'p_1' ? { ...s, releaseClaim: true } : s)) });
  assert.equal(mgr.removedSeat('GM-R1', 'u1', one), 1);
  assert.equal(mgr.removedSeat('GM-R1', 'u1', 'guess'), null, 'only the phone that held the seat');
  assert.equal(mgr.removedSeat('GM-R1', 'u5', five), null);
  // Coming back with the old token is told, not silently seated again.
  const stale = join('u1', 'p_1', one);
  assert.deepEqual(stale.ok ? null : [stale.code, stale.seat], ['SEAT_REMOVED', 1]);

  // The note survives a server restart.
  const restarted = new GMRoomManager();
  restarted.importSnapshot(mgr.exportSnapshot('GM-R1')!);
  assert.equal(restarted.removedSeat('GM-R1', 'u1', one), 1);

  // Fewer players: the phone whose seat no longer exists is told too.
  mgr.syncFromHost('GM-R1', 'h', { seats: seats.slice(0, 4) });
  assert.equal(mgr.removedSeat('GM-R1', 'u5', five), 5);

  // The code alone no longer seats it, in the same tab or a new one of the same browser.
  const again = mgr.joinAsPlayer('GM-R1', { id: 'u1', name: 'u1' }, { seatId: 'p_2' });
  assert.equal(again.ok ? null : again.code, 'NEEDS_HOST');
});

test('GM room: a reloaded host that has not heard of a join cannot rename or unseat that phone', () => {
  const mgr = new GMRoomManager();
  const seats = ['a', 'b', 'c', 'd'].map((n, i) => ({ id: `p_${i + 1}`, name: n, roleId: null, roleSource: 'unassigned' as const }));
  mgr.syncFromHost('GM-F1', 'h', { deckMode: 'physical_cards', status: 'setup', seats });
  mgr.joinAsPlayer('GM-F1', { id: 'u1', name: 'Huy' }, { seatId: 'p_1' });

  // What the host stored before the join: the old name, no claim; seat 2 was renamed by hand.
  const stale = seats.map((s, i) => ({ ...s, name: i === 1 ? 'Mai' : s.name, claimedByUserId: null }));
  const first = mgr.syncFromHost('GM-F1', 'h', { seats: stale, resumed: true });
  assert.ok(first.ok);
  assert.deepEqual(first.ok && first.room.seats.slice(0, 2).map((s) => [s.name, s.claimedByUserId]), [['Huy', 'u1'], ['Mai', null]]);

  // Once caught up, the moderator may still rename a seated player.
  mgr.syncFromHost('GM-F1', 'h', { seats: stale.map((s, i) => (i === 0 ? { ...s, name: 'Huy K', claimedByUserId: 'u1' } : s)) });
  assert.equal(mgr.getHostState('GM-F1')!.seats[0].name, 'Huy K');
});

test('a phone gets the deck as dealt: counts in role order, frozen at the start, nobody\'s seat', () => {
  const mgr = new GMRoomManager();
  const seats = (...roles: RoleId[]) => roles.map((roleId, i) => ({ id: `p_${i + 1}`, name: `P${i + 1}`, roleId }));
  const dealt: RoleId[] = ['seer', 'werewolf', 'cursed', 'villager', 'werewolf'];
  mgr.syncFromHost('GM-7001', 'host', { deckMode: 'virtual_deck', status: 'setup', seats: seats(...dealt) });
  const join = mgr.joinAsPlayer('GM-7001', { id: 'phone', name: 'Phone' });
  assert.ok(join.ok);
  assert.equal(join.ok && join.view.roleDeck, undefined, 'nothing to show before the deal');

  const view = () => mgr.getPlayerView('GM-7001', 'phone')!;
  const sorted = ['villager', 'werewolf', 'werewolf', 'seer', 'cursed'].sort();
  mgr.syncFromHost('GM-7001', 'host', { status: 'in_match', seats: seats(...dealt), deck: dealt });
  assert.deepEqual([...view().roleDeck!].sort(), sorted);
  const first = view().roleDeck;

  // The Cursed turns and somebody dies: the host's seats change, the list does not.
  const later = seats('seer', 'werewolf', 'werewolf', 'villager', 'werewolf').map((s, i) => ({ ...s, isAlive: i !== 0 }));
  mgr.syncFromHost('GM-7001', 'host', { status: 'in_match', seats: later, deck: dealt });
  assert.deepEqual(view().roleDeck, first);
  // Nothing in the view names another seat's role: only the deck lists roles besides my own.
  const { roleDeck, mySeat, ...rest } = view();
  assert.doesNotMatch(JSON.stringify(rest), /werewolf|seer|cursed|villager/);

  mgr.syncFromHost('GM-7001', 'host', { status: 'setup', resetMatch: true, seats: seats(...dealt) });
  assert.equal(view().roleDeck, undefined);

  // A room the server lost mid-match comes back from the host: its `deck`, not the turned roles.
  mgr.syncFromHost('GM-7002', 'host', { status: 'in_match', seats: later, deck: dealt });
  assert.deepEqual([...mgr.getHostState('GM-7002')!.roleDeck!].sort(), sorted);
});

test('the one who fell with a hanged player is told so on their own phone only', () => {
  const mgr = new GMRoomManager();
  const seats = (...dead: number[]) =>
    ['villager', 'villager', 'werewolf', 'villager', 'villager'].map((roleId, i) => ({
      id: `p_${i + 1}`,
      name: `P${i + 1}`,
      roleId: roleId as RoleId,
      isAlive: !dead.includes(i),
      // The host names the hanged player on whoever fell with them; here also on a living seat, which is ignored.
      fellWith: i === 1 || i === 2 ? 'P1' : undefined,
    }));
  mgr.syncFromHost('GM-7101', 'host', { deckMode: 'virtual_deck', status: 'setup', seats: seats() });
  for (const i of [1, 2, 3]) assert.ok(mgr.joinAsPlayer('GM-7101', { id: `phone${i}`, name: `Máy ${i}` }).ok);
  mgr.syncFromHost('GM-7101', 'host', { status: 'in_match', seats: seats() });
  mgr.syncFromHost('GM-7101', 'host', { status: 'in_match', phase: 'day', seats: seats(0, 1) });

  const phones = [1, 2, 3].map((i) => mgr.getPlayerView('GM-7101', `phone${i}`)!);
  const fallen = phones.find((v) => v.mySeat?.id === 'p_2')!;
  assert.equal(fallen.mySeat?.fellWith, 'P1');
  for (const other of phones.filter((v) => v !== fallen)) assert.doesNotMatch(JSON.stringify(other), /fellWith/);

  mgr.syncFromHost('GM-7101', 'host', { status: 'setup', resetMatch: true });
  assert.doesNotMatch(JSON.stringify(mgr.getHostState('GM-7101')!.seats.map((s) => s.fellWith ?? null)), /P1/);
});

test('by code, a network other than the host\'s holds 8 seats at most; the host\'s own is not counted', () => {
  const mgr = new GMRoomManager();
  const code = 'GM-5001';
  assert.ok(mgr.syncFromHost(code, 'host', { deckMode: 'virtual_deck', status: 'setup', playerCount: 6 }, undefined, 'home').ok);
  const join = (id: string, net: string, playerToken?: string) => mgr.joinAsPlayer(code, { id, name: id }, { net, playerToken });
  const first = join('s0', 'stranger');
  for (let i = 1; i < 8; i++) assert.ok(join(`s${i}`, 'stranger').ok);
  const ninth = join('s8', 'stranger');
  assert.ok(!ninth.ok && ninth.code === 'NETWORK_SEATS');
  assert.ok(!ninth.ok && ninth.ask, 'and may ask the moderator instead');
  assert.equal(mgr.getHostState(code)!.seats.length, 8, 'the table grew to 8 and stopped');
  assert.ok(first.ok && join('s0', 'stranger', first.playerToken).ok, 'coming back to a held seat is not a new one');
  for (let i = 0; i < 10; i++) assert.ok(join(`h${i}`, 'home').ok);

  const woke = new GMRoomManager();
  woke.importSnapshot(JSON.parse(JSON.stringify(mgr.exportSnapshot(code))));
  assert.equal(woke.joinAsPlayer(code, { id: 's9', name: 's9' }, { net: 'stranger' }).ok, false);
  assert.doesNotMatch(JSON.stringify(woke.getHostState(code)), /stranger|home/, 'the host is never shown a network');
});

test('seats nobody named carry village names, and two phones cannot both be the same one', () => {
  const mgr = new GMRoomManager();
  const created = mgr.syncFromHost('GM-6001', 'host_1', { deckMode: 'virtual_deck', status: 'setup', playerCount: 20 });
  assert.equal(created.ok, true);
  const names = () => mgr.getHostState('GM-6001')!.seats.map((s) => s.name);
  const apart = () => names().every((a, i) => names().every((b, j) => i === j || !readsAlike(a, b)));
  assert.ok(names().every(isVillageName) && apart(), names().join(', '));
  const [first, second] = names();
  const seats = mgr.getHostState('GM-6001')!.seats;
  assert.equal(mgr.joinAsPlayer('GM-6001', { id: 'u_a', name: first }).ok, true);
  // The second phone drew the same name: it keeps the name of the seat it got.
  assert.equal(mgr.joinAsPlayer('GM-6001', { id: 'u_b', name: first }).ok, true);
  assert.equal(names()[1], second);
  assert.equal(mgr.joinAsPlayer('GM-6001', { id: 'u_c', name: first }, { seatId: seats[4].id }).ok, true);
  assert.ok(apart(), names().join(', '));
  // A typed name is nobody's business.
  assert.equal(mgr.joinAsPlayer('GM-6001', { id: 'u_d', name: 'Lan' }).ok, true);
  assert.ok(names().includes('Lan'));
});

test('a table of twenty seats with every name box empty is dealt twenty different names', () => {
  const seats = Array.from({ length: 20 }, (_, i) => ({ id: `p_${i + 1}`, name: '' }));
  for (let run = 0; run < 200; run++) {
    const mgr = new GMRoomManager();
    assert.equal(mgr.syncFromHost('GM-6002', 'host_1', { deckMode: 'virtual_deck', status: 'setup', seats }).ok, true);
    const names = mgr.getHostState('GM-6002')!.seats.map((s) => s.name);
    assert.ok(names.every(isVillageName), names.join(', '));
    assert.ok(names.every((a, i) => names.every((b, j) => i === j || !readsAlike(a, b))), names.join(', '));
  }
});

test('a phone that comes back keeps the village name it was given, after the other holder has gone', () => {
  const mgr = new GMRoomManager();
  const created = mgr.syncFromHost('GM-6003', 'host_1', { deckMode: 'virtual_deck', status: 'setup', playerCount: 6 });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const names = () => mgr.getHostState('GM-6003')!.seats.map((s) => s.name);
  const [first, second] = names();
  assert.equal(mgr.joinAsPlayer('GM-6003', { id: 'u_a', name: first }).ok, true);
  const b = mgr.joinAsPlayer('GM-6003', { id: 'u_b', name: first });
  assert.equal(b.ok, true);
  // The moderator renames the first seat, then the second phone reloads and asks under the name it drew.
  const seats = mgr.getHostState('GM-6003')!.seats.map((s, i) => (i === 0 ? { ...s, name: 'Lan' } : s));
  mgr.syncFromHost('GM-6003', 'host_1', { deckMode: 'virtual_deck', status: 'setup', seats }, created.hostSecret);
  assert.equal(names()[0], 'Lan');
  assert.equal(mgr.joinAsPlayer('GM-6003', { id: 'u_b', name: first }, { playerToken: b.ok ? b.playerToken : '' }).ok, true);
  assert.equal(names()[1], second);
});

test('the moderator who signs in or out keeps the table: the secret proves it, a new id alone does not', () => {
  const mgr = new GMRoomManager();
  const seats = [{ id: 'p_1', name: 'An' }, { id: 'p_2', name: 'Binh' }];
  const made = mgr.syncFromHost('GM-2002', 'guest_1', { seats });
  assert.ok(made.ok);
  if (!made.ok) return;
  const again = mgr.syncFromHost('GM-2002', 'acc_new', { seats }, made.hostSecret);
  assert.equal(again.ok, true);
  for (const wrong of [undefined, 'not-the-secret']) {
    assert.equal(mgr.syncFromHost('GM-2002', 'acc_other', { seats }, wrong).ok, false);
  }
});

test('a "new match" that arrives together with the started match starts it for the phones too', () => {
  const mgr = new GMRoomManager();
  const seats = (role: 'seer' | 'witch', alive = true) =>
    Array.from({ length: 4 }, (_, i) => ({ id: `p_${i + 1}`, name: `P${i + 1}`, roleId: i ? ('villager' as const) : role, isAlive: i ? true : alive }));
  mgr.syncFromHost('GM-7201', 'host', { deckMode: 'virtual_deck', status: 'setup', seats: seats('seer') });
  assert.ok(mgr.joinAsPlayer('GM-7201', { id: 'phone', name: 'P1' }).ok);
  mgr.syncFromHost('GM-7201', 'host', { status: 'in_match', seats: seats('seer', false), result: 'villagers' });
  const first = mgr.getHostState('GM-7201')!.matchId;

  // The reset sync was lost: the next one carries it along with the new deal.
  const out = mgr.syncFromHost('GM-7201', 'host', { status: 'in_match', phase: 'night', resetMatch: true, seats: seats('witch'), result: null });
  assert.ok(out.ok);
  const view = mgr.getPlayerView('GM-7201', 'phone')!;
  assert.equal(view.status, 'in_match');
  assert.equal(view.mySeat?.roleId, 'witch');
  assert.equal(view.result, null);
  assert.equal(view.roleDeck?.includes('witch'), true, 'the new deck, not the last one');
  assert.equal(view.roleDeck?.includes('seer'), false);
  assert.notEqual(out.ok && out.room.matchId, first);

  // It can also arrive after somebody of the new match has died: they stay dead on their phone.
  const late = mgr.syncFromHost('GM-7201', 'host', { status: 'in_match', phase: 'day', resetMatch: true, seats: seats('witch', false) });
  assert.ok(late.ok);
  assert.equal(mgr.getPlayerView('GM-7201', 'phone')!.mySeat?.isAlive, false);
});

test('every change to a room numbers it higher, even within one millisecond or after the clock steps back', (t) => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const mgr = new GMRoomManager();
  const seen: number[] = [];
  const note = () => seen.push(mgr.getHostState('GM-7301')!.updatedAt);
  const sync = () => mgr.syncFromHost('GM-7301', 'host', { deckMode: 'physical_cards', status: 'setup', playerCount: 6 });
  sync(); note();
  sync(); note();
  assert.ok(mgr.joinAsPlayer('GM-7301', { id: 'phone', name: 'A' }).ok); note();
  now -= 5_000;
  assert.ok(mgr.submitSelfRole('GM-7301', 'phone', 'seer').ok); note();
  assert.ok(mgr.leaveAsPlayer('GM-7301', 'phone').ok); note();
  sync(); note();
  assert.deepEqual(seen, [...new Set(seen)].sort((a, b) => a - b));
});

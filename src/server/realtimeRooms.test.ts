import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, normalizeRoomCode, safeClientChatId, type RealtimePropEvent } from './realtimeRooms';
import { startPast } from './testGate.ts';
import { isVillageName, readsAlike } from '../game/villageNames.ts';

test('normalizeRoomCode strips invalid symbols and uppercases cleanly', () => {
  assert.equal(normalizeRoomCode(' wolf-123!@# '), 'WOLF-123');
  assert.equal(normalizeRoomCode('ab'), 'AB');
});

test('createOrJoinRoom refuses to re-join as a lobby bot id', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('WOLF-2002', { id: 'u1', name: 'Host', avatar: '🐺', elo: 1600 });
  const added = mgr.addBot('WOLF-2002', 'u1');
  assert.ok(added.ok);
  if (!added.ok) return;
  const bot = added.room.participants.find((p) => p.isBot)!;
  const res = mgr.createOrJoinRoom('WOLF-2002', { id: bot.id, name: 'Eve', avatar: '🔮', elo: 1500 });
  assert.equal(res.ok, false);
});

test('createOrJoinRoom supports multi-user join, idempotent reconnect, and rejects invalid codes', () => {
  const mgr = new RealtimeRoomManager();

  const bad = mgr.createOrJoinRoom('a', { id: 'u1', name: 'Host', avatar: '🐺', elo: 1600 });
  assert.equal(bad.ok, false);

  const missing = mgr.createOrJoinRoom(
    'WOLF-9999',
    { id: 'u2', name: 'Guest', avatar: '🔮', elo: 1500 },
    { createIfMissing: false }
  );
  assert.equal(missing.ok, false);

  const created = mgr.createOrJoinRoom('WOLF-1001', { id: 'u1', name: 'Host', avatar: '🐺', elo: 1600 });
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.created, true);
    assert.equal(created.room.hostId, 'u1');
    assert.equal(created.room.participants.length, 1);
  }

  const joined = mgr.createOrJoinRoom('WOLF-1001', { id: 'u2', name: 'Guest', avatar: '🔮', elo: 1520 });
  assert.equal(joined.ok, true);
  if (joined.ok) {
    assert.equal(joined.created, false);
    assert.equal(joined.room.participants.length, 2);
    assert.equal(joined.room.participants[1].isHost, false);
  }

  // Idempotent reconnect does not duplicate participant
  const reconn = mgr.createOrJoinRoom('WOLF-1001', { id: 'u2', name: 'Guest Renamed', avatar: '🔮', elo: 1550 });
  assert.equal(reconn.ok, true);
  if (reconn.ok) {
    assert.equal(reconn.room.participants.length, 2);
    assert.equal(reconn.room.participants[1].name, 'Guest Renamed');
  }
});

test('host-only actions reject non-hosts and allow host to addBot, fillBots, kick, updateConfig, and startMatch', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('WOLF-2002', { id: 'host', name: 'Host', avatar: '🐺', elo: 1600 }, { villageSize: 6 });
  mgr.createOrJoinRoom('WOLF-2002', { id: 'guest', name: 'Guest', avatar: '🛡️', elo: 1500 });

  // Non-host denied on all host controls
  assert.equal(mgr.addBot('WOLF-2002', 'guest').ok, false);
  assert.equal(mgr.fillBots('WOLF-2002', 'guest').ok, false);
  assert.equal(mgr.kickParticipant('WOLF-2002', 'guest', 'host').ok, false);
  assert.equal(mgr.updateConfig('WOLF-2002', 'guest', { villageSize: 10 }).ok, false);
  assert.equal(startPast(mgr, 'WOLF-2002', 'guest').ok, false);

  // Host cannot self-kick
  assert.equal(mgr.kickParticipant('WOLF-2002', 'host', 'host').ok, false);

  // Host fills bots up to villageSize=6
  const filled = mgr.fillBots('WOLF-2002', 'host');
  assert.equal(filled.ok, true);
  if (filled.ok) {
    assert.equal(filled.room.participants.length, 6);
  }

  // New real human joining a bot-filled room evicts a bot to make space
  const thirdHuman = mgr.createOrJoinRoom('WOLF-2002', { id: 'u3', name: 'Player 3', avatar: '🧪', elo: 1540 });
  assert.equal(thirdHuman.ok, true);
  if (thirdHuman.ok) {
    assert.equal(thirdHuman.room.participants.length, 6);
    assert.ok(thirdHuman.room.participants.some((p) => p.id === 'u3'));
  }

  // Host kicks guest
  const kicked = mgr.kickParticipant('WOLF-2002', 'host', 'guest');
  assert.equal(kicked.ok, true);
  if (kicked.ok) {
    assert.equal(kicked.kickedId, 'guest');
    assert.equal(kicked.room.participants.some((p) => p.id === 'guest'), false);
  }

  // Host starts match
  const started = startPast(mgr, 'WOLF-2002', 'host');
  assert.equal(started.ok, true);
  if (started.ok) {
    assert.equal(started.room.status, 'in_match');
  }
});

test('leaveRoom promotes next human host and deletes room when all humans leave', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('WOLF-3003', { id: 'h1', name: 'Host 1', avatar: '🐺', elo: 1600 });
  mgr.createOrJoinRoom('WOLF-3003', { id: 'h2', name: 'Host 2', avatar: '🔮', elo: 1580 });
  mgr.addBot('WOLF-3003', 'h1');

  const afterH1Leaves = mgr.leaveRoom('WOLF-3003', 'h1');
  assert.equal(afterH1Leaves.deleted, false);
  assert.equal(afterH1Leaves.room?.hostId, 'h2');
  assert.equal(afterH1Leaves.room?.participants.find((p) => p.id === 'h2')?.isHost, true);

  // When last human leaves, room with only bots left is auto-deleted
  const afterH2Leaves = mgr.leaveRoom('WOLF-3003', 'h2');
  assert.equal(afterH2Leaves.deleted, true);
  assert.equal(mgr.getRoom('WOLF-3003'), null);
});

test('rooms maintain strict isolation for chat and votes with idempotent chat IDs', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('ROOM-A', { id: 'u1', name: 'Alice', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('ROOM-B', { id: 'u2', name: 'Bob', avatar: '🛡️', elo: 1500 });

  const c1 = mgr.postChat('ROOM-A', {
    id: 'msg-1',
    senderId: 'u1',
    senderName: 'Alice',
    text: 'Hello Room A',
    timestamp: 1000,
  });
  assert.equal(c1.ok, true);

  // Duplicate ID is idempotent
  mgr.postChat('ROOM-A', {
    id: 'msg-1',
    senderId: 'u1',
    senderName: 'Alice',
    text: 'Hello Room A duplicate',
    timestamp: 1001,
  });

  mgr.castVote('ROOM-A', 'u1', 'target_x');

  const roomA = mgr.getRoom('ROOM-A');
  const roomB = mgr.getRoom('ROOM-B');
  assert.equal(roomA?.chatMessages.length, 1);
  assert.equal(roomA?.chatMessages[0].text, 'Hello Room A');
  assert.equal(roomA?.votes['u1'], 'target_x');

  assert.equal(roomB?.chatMessages.length, 0);
  assert.deepEqual(roomB?.votes, {});
  assert.equal(mgr.listOpenRooms().length, 2);
});

test('startMatch requires >= 4 players, assigns authoritative matchRoles, and blocks late joins', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('ONL-7777', { id: 'host_1', name: 'Host', avatar: '🐺', elo: 1600 }, { villageSize: 6 });
  mgr.createOrJoinRoom('ONL-7777', { id: 'guest_2', name: 'Guest', avatar: '🔮', elo: 1500 });

  // Too few players -> rejected
  const tooEarly = startPast(mgr, 'ONL-7777', 'host_1');
  assert.equal(tooEarly.ok, false);

  // Fill bots to reach 6
  const filled = mgr.fillBots('ONL-7777', 'host_1');
  assert.equal(filled.ok, true);

  // Host starts -> server assigns role for every participant
  const started = startPast(mgr, 'ONL-7777', 'host_1');
  assert.equal(started.ok, true);
  if (started.ok) {
    assert.equal(started.room.status, 'in_match');
    assert.ok(started.room.matchRoles);
    assert.equal(Object.keys(started.room.matchRoles!).length, 6);
    assert.ok(started.room.matchRoles!['host_1']);
    assert.ok(started.room.matchRoles!['guest_2']);
  }

  // Late stranger cannot join an in-progress match
  const lateJoin = mgr.createOrJoinRoom(
    'ONL-7777',
    { id: 'late_3', name: 'Late', avatar: '🛡️', elo: 1500 },
    { createIfMissing: false }
  );
  assert.equal(lateJoin.ok, false);
});

test('in_match disconnect preserves participant as disconnected until all humans disconnect, and supports water prop type', () => {
  const waterProp: RealtimePropEvent = {
    id: 'prop_water_1',
    propType: 'water',
    fromPlayerId: 'h1',
    targetPlayerId: 'h2',
    timestamp: Date.now(),
  };
  assert.equal(waterProp.propType, 'water');

  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('ONL-8888', { id: 'h1', name: 'Host', avatar: '🐺', elo: 1600 }, { villageSize: 4 });
  mgr.createOrJoinRoom('ONL-8888', { id: 'h2', name: 'Guest', avatar: '🔮', elo: 1550 });
  mgr.fillBots('ONL-8888', 'h1');
  const started = startPast(mgr, 'ONL-8888', 'h1');
  assert.equal(started.ok, true);

  // Disconnect during in_match keeps participant with connected=false
  const dc1 = mgr.leaveRoom('ONL-8888', 'h2', { isDisconnect: true });
  assert.equal(dc1.deleted, false);
  const h2AfterDc = dc1.room?.participants.find((p) => p.id === 'h2');
  assert.ok(h2AfterDc, 'disconnected in_match participant must remain in roster');
  assert.equal(h2AfterDc?.connected, false);

  // Reconnecting restores connected=true without blocking
  const reconn = mgr.createOrJoinRoom(
    'ONL-8888',
    { id: 'h2', name: 'Guest', avatar: '🔮', elo: 1550 },
    { createIfMissing: false }
  );
  assert.equal(reconn.ok, true);
  if (reconn.ok) {
    assert.equal(reconn.room.participants.find((p) => p.id === 'h2')?.connected, true);
  }

  // Disconnecting ALL humans keeps active in_match room alive (rely on idle TTL, not instant deletion)
  mgr.leaveRoom('ONL-8888', 'h2', { isDisconnect: true });
  const dcAll = mgr.leaveRoom('ONL-8888', 'h1', { isDisconnect: true });
  assert.equal(dcAll.deleted, false);
  const savedRoom = mgr.getRoom('ONL-8888');
  assert.ok(savedRoom, 'active in_match room must survive brief disconnects');
  assert.equal(savedRoom.participants.find((p) => p.id === 'h1')?.connected, false);
});

test('recordProp anti-cheat blocks dead Ghosts, Night throws, self-throws, and dead targets while allowing living Day throws', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_700_000_000;

  mgr.createOrJoinRoom('PROP-SEC', { id: 'u_host', name: 'Host', avatar: '👑', elo: 1600 }, { villageSize: 5 });
  mgr.createOrJoinRoom('PROP-SEC', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1550 });
  mgr.createOrJoinRoom('PROP-SEC', { id: 'u_seer', name: 'Seer', avatar: '🔮', elo: 1550 });
  mgr.createOrJoinRoom('PROP-SEC', { id: 'u_vil', name: 'Villager', avatar: '🧑‍🌾', elo: 1500 });
  mgr.createOrJoinRoom('PROP-SEC', { id: 'u_victim', name: 'Victim', avatar: '🎯', elo: 1500 });

  assert.equal(
    startPast(mgr, 'PROP-SEC', 'u_host', {
      now: t0,
      customRoles: {
        u_host: 'villager',
        u_wolf: 'werewolf',
        u_seer: 'seer',
        u_vil: 'villager',
        u_victim: 'villager',
      },
    }).ok,
    true
  );

  // Night 1: even living -> living is REJECTED at Night
  const nightLivingProp = mgr.recordProp('PROP-SEC', {
    id: 'p_night_living',
    propType: 'tomato',
    fromPlayerId: 'u_host',
    targetPlayerId: 'u_seer',
    timestamp: t0 + 100,
  });
  assert.equal(nightLivingProp.ok, false);
  assert.equal(mgr.getRecentProps('PROP-SEC').length, 0);

  // Kill u_victim on Night 1 -> Dawn (day_discussion) via uniform timer tick (2B)
  assert.equal(mgr.submitNightAction('PROP-SEC', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_victim' }, t0 + 200).ok, true);
  assert.equal(mgr.submitNightAction('PROP-SEC', 'u_wolf', { actionType: 'confirm_done' }, t0 + 250).ok, true);
  assert.equal(mgr.getMatchState('PROP-SEC')?.nightStepIndex, 0, '2B: confirm_done must not jump night step early');
  let tCur = mgr.getMatchState('PROP-SEC')!.phaseEndsAt + 1;
  mgr.tickRoom('PROP-SEC', tCur);
  assert.equal(mgr.submitNightAction('PROP-SEC', 'u_seer', { actionType: 'confirm_done' }, tCur + 50).ok, true);
  tCur = mgr.getMatchState('PROP-SEC')!.phaseEndsAt + 1;
  mgr.tickRoom('PROP-SEC', tCur);
  assert.equal(mgr.getMatchState('PROP-SEC')?.phase, 'day_discussion');

  // Day Discussion: dead Ghost MUST NOT throw props
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_ghost_day',
      propType: 'tomato',
      fromPlayerId: 'u_victim',
      targetPlayerId: 'u_wolf',
      timestamp: tCur + 100,
    }).ok,
    false
  );

  // Day Discussion: living player MUST NOT throw at dead tombstone or at self
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_to_dead',
      propType: 'rose',
      fromPlayerId: 'u_host',
      targetPlayerId: 'u_victim',
      timestamp: tCur + 110,
    }).ok,
    false
  );
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_self',
      propType: 'egg',
      fromPlayerId: 'u_host',
      targetPlayerId: 'u_host',
      timestamp: tCur + 120,
    }).ok,
    false
  );

  // Day Discussion: living -> other living SUCCEEDS
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_day_discuss_ok',
      propType: 'rose',
      fromPlayerId: 'u_host',
      targetPlayerId: 'u_seer',
      timestamp: tCur + 130,
    }).ok,
    true
  );

  // Day Voting: Host unilateral skip is rejected (U-2); 100% living consensus day_ready transitions (1A)
  assert.equal(mgr.advancePhase('PROP-SEC', 'u_host', tCur + 200).ok, false);
  for (const uid of ['u_host', 'u_wolf', 'u_seer', 'u_vil']) {
    assert.equal(mgr.submitDayReady('PROP-SEC', uid, true, tCur + 200).ok, true);
  }
  assert.equal(mgr.getMatchState('PROP-SEC')?.phase, 'day_voting');

  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_ghost_vote',
      propType: 'water',
      fromPlayerId: 'u_victim',
      targetPlayerId: 'u_wolf',
      timestamp: tCur + 210,
    }).ok,
    false
  );
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_day_vote_ok',
      propType: 'water',
      fromPlayerId: 'u_seer',
      targetPlayerId: 'u_host',
      timestamp: tCur + 220,
    }).ok,
    true
  );

  // Advance to Night 2 via voting deadline tick: dead Ghost and living players BOTH rejected during Night
  tCur = mgr.getMatchState('PROP-SEC')!.phaseEndsAt + 1;
  mgr.tickRoom('PROP-SEC', tCur);
  assert.equal(mgr.getMatchState('PROP-SEC')?.phase, 'night');
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_ghost_night2',
      propType: 'tomato',
      fromPlayerId: 'u_victim',
      targetPlayerId: 'u_host',
      timestamp: tCur + 10,
    }).ok,
    false
  );
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_living_night2',
      propType: 'tomato',
      fromPlayerId: 'u_host',
      targetPlayerId: 'u_seer',
      timestamp: tCur + 20,
    }).ok,
    false
  );

  // Only the 2 legal Day props were recorded
  assert.deepEqual(
    mgr.getRecentProps('PROP-SEC').map((p) => p.id),
    ['p_day_discuss_ok', 'p_day_vote_ok']
  );
});

test('3D pose sync clamps coordinates, enforces authoritative isGhost, and hides ghosts from living viewers', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_800_000_000;

  mgr.createOrJoinRoom('POSE-1', { id: 'u_host', name: 'Host', avatar: '👑', elo: 1600 }, { villageSize: 5 });
  mgr.createOrJoinRoom('POSE-1', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1550 });
  mgr.createOrJoinRoom('POSE-1', { id: 'u_seer', name: 'Seer', avatar: '🔮', elo: 1550 });
  mgr.createOrJoinRoom('POSE-1', { id: 'u_ghost1', name: 'Ghost 1', avatar: '👻', elo: 1500 });
  mgr.createOrJoinRoom('POSE-1', { id: 'u_ghost2', name: 'Ghost 2', avatar: '💀', elo: 1500 });

  assert.equal(
    startPast(mgr, 'POSE-1', 'u_host', {
      now: t0,
      customRoles: {
        u_host: 'villager',
        u_wolf: 'werewolf',
        u_seer: 'seer',
        u_ghost1: 'villager',
        u_ghost2: 'villager',
      },
    }).ok,
    true
  );

  // Kill u_ghost1 on Night 1 -> Dawn via timer ticks (2B)
  mgr.submitNightAction('POSE-1', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_ghost1' }, t0 + 100);
  mgr.submitNightAction('POSE-1', 'u_wolf', { actionType: 'confirm_done' }, t0 + 120);
  let tCur = mgr.getMatchState('POSE-1')!.phaseEndsAt + 1;
  mgr.tickRoom('POSE-1', tCur);
  mgr.submitNightAction('POSE-1', 'u_seer', { actionType: 'confirm_done' }, tCur + 50);
  tCur = mgr.getMatchState('POSE-1')!.phaseEndsAt + 1;
  mgr.tickRoom('POSE-1', tCur);
  assert.equal(mgr.getMatchState('POSE-1')?.phase, 'day_discussion');

  // Living player updates pose with out-of-bounds coordinates -> clamped safely to [-52, 52] (M-2)
  const livingPoseRes = mgr.updatePlayerPose(
    'POSE-1',
    'u_host',
    { x: 999, y: -50, z: -999, yaw: 1.2, stance: 'standing', isRoaming: true, isGhost: true },
    tCur + 200
  );
  assert.equal(livingPoseRes.ok, true);
  if (livingPoseRes.ok) {
    assert.equal(livingPoseRes.pose.x, 52);
    assert.equal(livingPoseRes.pose.z, -52);
    assert.equal(livingPoseRes.pose.y, -4);
    // Authoritative server forces isGhost=false for living player
    assert.equal(livingPoseRes.pose.isGhost, false);
  }
  assert.equal(mgr.getPlayerPose('POSE-1', 'u_host', tCur + 210)?.x, 52);

  // Dead player tries to spoof isGhost=false -> server forces isGhost=true
  const ghostPoseRes = mgr.updatePlayerPose(
    'POSE-1',
    'u_ghost1',
    { x: 4.5, y: 3.2, z: -2.1, yaw: 0.5, stance: 'ghost', isGhost: false },
    tCur + 250
  );
  assert.equal(ghostPoseRes.ok, true);
  if (ghostPoseRes.ok) {
    assert.equal(ghostPoseRes.pose.isGhost, true);
  }

  // Living viewer MUST NOT see dead ghost poses
  assert.equal(mgr.canViewerSeeGhosts('POSE-1', 'u_seer'), false);
  const livingViewPoses = mgr.getPlayerPosesForViewer('POSE-1', 'u_seer', tCur + 300);
  assert.ok(livingViewPoses['u_host'], 'living viewer sees living peers');
  assert.equal(livingViewPoses['u_ghost1'], undefined, 'living viewer must NEVER receive ghost poses');

  // Dead ghost viewer CAN see both living players and other ghosts
  assert.equal(mgr.canViewerSeeGhosts('POSE-1', 'u_ghost1'), true);
  const ghostViewPoses = mgr.getPlayerPosesForViewer('POSE-1', 'u_ghost1', tCur + 300);
  assert.ok(ghostViewPoses['u_host']);
  assert.ok(ghostViewPoses['u_ghost1']);
});

test('host migration updates match.players.isHost and disconnect grace tick promotes new host or closes empty rooms', () => {
  const mgr = new RealtimeRoomManager({
    hostDisconnectGraceMs: 15_000,
    participantDisconnectGraceMs: 25_000,
    emptyMatchGraceMs: 60_000,
  });
  const t0 = 1_700_900_000_000;

  const created = mgr.createOrJoinRoom('MIG-1', { id: 'h1', name: 'Original Host', avatar: '👑', elo: 1650 }, { villageSize: 4 });
  assert.equal(created.ok, true);
  const v1 = created.ok ? created.room.version ?? 0 : 0;
  mgr.createOrJoinRoom('MIG-1', { id: 'h2', name: 'Next Host', avatar: '🔮', elo: 1580 });
  mgr.fillBots('MIG-1', 'h1');
  assert.equal(startPast(mgr, 'MIG-1', 'h1', { now: t0 }).ok, true);

  const afterStart = mgr.getRoom('MIG-1')!;
  assert.ok((afterStart.version ?? 0) > v1, 'room version must increase monotonically');

  // Host disconnects during match -> stays host briefly inside grace window
  mgr.leaveRoom('MIG-1', 'h1', { isDisconnect: true, now: t0 + 1000 });
  assert.equal(mgr.getRoom('MIG-1')?.hostId, 'h1');

  // In a running night nothing moves: a new crown would say that somebody's phone went dark.
  mgr.tickRoom('MIG-1', t0 + 17_000);
  assert.equal(mgr.getRoom('MIG-1')?.hostId, 'h1');
  Object.assign(mgr.getMatchState('MIG-1')!, { phase: 'day_discussion', phaseEndsAt: t0 + 600_000 });

  // Tick past host disconnect grace (15s) -> promotes h2 and syncs match.players isHost!
  const tick1 = mgr.tickRoom('MIG-1', t0 + 25_000);
  assert.equal(tick1.changed, true);
  assert.equal(tick1.hostChanged?.newHostId, 'h2');
  assert.equal(tick1.hostChanged?.reason, 'disconnected');

  const roomAfter = mgr.getRoom('MIG-1')!;
  assert.equal(roomAfter.hostId, 'h2');
  assert.equal(roomAfter.participants.find((p) => p.id === 'h2')?.isHost, true);
  const matchAfter = mgr.getMatchState('MIG-1')!;
  assert.equal(matchAfter.players.find((p) => p.id === 'h2')?.isHost, true);
  assert.equal(matchAfter.players.find((p) => p.id === 'h1')?.isHost, false);

  // Now remaining human h2 also disconnects -> past emptyMatchGraceMs (60s) -> room is deleted cleanly!
  mgr.leaveRoom('MIG-1', 'h2', { isDisconnect: true, now: t0 + 30_000 });
  const tick2 = mgr.tickRoom('MIG-1', t0 + 120_000);
  assert.equal(tick2.deleted, true);
  assert.ok(tick2.closedReason);
  assert.equal(mgr.getRoom('MIG-1'), null);
});

test('listAllRoomCodes returns all active rooms beyond the 24-room lobby display cap', () => {
  const mgr = new RealtimeRoomManager();
  for (let i = 0; i < 30; i++) {
    mgr.createOrJoinRoom(`BULK-${i + 1}`, { id: `u_${i}`, name: `User ${i}`, avatar: '🐺', elo: 1500 });
  }
  assert.equal(mgr.listOpenRooms().length, 24);
  assert.equal(mgr.listAllRoomCodes().length, 30);
});



test('safeClientChatId rejects server-owned id prefixes so players cannot pre-empt system lines', () => {
  assert.match(safeClientChatId('sys_rematch_7', 'u1'), /^u_u1_/);
  assert.match(safeClientChatId('bot_day_1', 'u1'), /^u_u1_/);
  assert.equal(safeClientChatId('msg_abc-1', 'u1'), 'msg_abc-1');
  assert.match(safeClientChatId('', 'u1'), /^u_u1_/);
});

test('cold-start restore marks humans disconnected, re-arms host transfer and shifts phase clocks', () => {
  const t0 = 1_700_400_000_000;
  const a = new RealtimeRoomManager({ hostDisconnectGraceMs: 1000 });
  a.createOrJoinRoom('SNAP-1', { id: 'h', name: 'Host', avatar: '🐺', elo: 1500 }, { villageSize: 6 });
  a.createOrJoinRoom('SNAP-1', { id: 'g', name: 'Guest', avatar: '🔮', elo: 1500 });
  a.fillBots('SNAP-1', 'h');
  assert.equal(startPast(a, 'SNAP-1', 'h', { now: t0 }).ok, true);
  const snaps = JSON.parse(JSON.stringify(a.exportAllSnapshots()));
  const endsAt = snaps[0].matchState.phaseEndsAt as number;

  const b = new RealtimeRoomManager({ hostDisconnectGraceMs: 1000 });
  const restoredAt = t0 + 10 * 60_000; // server was down for 10 minutes
  assert.equal(b.importAllSnapshots(snaps, restoredAt - 0, t0), 1);
  const room = b.getRoom('SNAP-1')!;
  assert.ok(room.participants.filter((p) => !p.isBot).every((p) => p.connected === false));
  assert.equal(b.getMatchState('SNAP-1')!.phaseEndsAt, endsAt + 10 * 60_000);

  // First tick right after restore must not fast-forward phases, and the absent host gets replaced after grace.
  b.tickRoom('SNAP-1', restoredAt + 1);
  assert.equal(b.getMatchState('SNAP-1')!.round, 1);
});

test('night hides living poses (no "who is awake" leak); prop throws are rate limited per sender', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('SYNC-1', { id: 'a', name: 'A', avatar: '🙂', elo: 1500 }, { villageSize: 4 });
  for (const id of ['b', 'c', 'd']) mgr.createOrJoinRoom('SYNC-1', { id, name: id, avatar: '🙂', elo: 1500 });
  assert.equal(
    startPast(mgr, 'SYNC-1', 'a', { customRoles: { a: 'villager', b: 'werewolf', c: 'seer', d: 'villager' } }).ok,
    true
  );
  const pose = { x: 1, y: 0, z: 1, yaw: 0, stance: 'standing' as const, isRoaming: true, crouchBlend: 0, jumpOffset: 0, isGhost: false };
  assert.equal(mgr.getMatchState('SYNC-1')!.phase, 'night');
  assert.equal(mgr.updatePlayerPose('SYNC-1', 'b', pose).ok, false, 'awake wolf must not broadcast a pose at night');

  const m = mgr.getMatchState('SYNC-1')!;
  m.phase = 'day_discussion';
  assert.equal(mgr.updatePlayerPose('SYNC-1', 'b', pose).ok, true);

  const throwAt = (i: number) =>
    mgr.recordProp('SYNC-1', { id: `p${i}`, propType: 'tomato', fromPlayerId: 'a', targetPlayerId: 'c', timestamp: Date.now() });
  const results = Array.from({ length: 10 }, (_, i) => throwAt(i).ok);
  assert.deepEqual(results.filter(Boolean).length, 4, 'only a short burst of throws per sender is accepted');
  assert.equal(
    mgr.recordProp('SYNC-1', { id: 'other', propType: 'rose', fromPlayerId: 'd', targetPlayerId: 'c', timestamp: Date.now() }).ok,
    true,
    'another player is not blocked by A spam'
  );
});

test('living players cannot chat at night, cannot spoof ghost prefix, and identical setParticipantLang skips version bump', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('SEC-1', { id: 'a', name: 'A', avatar: '🙂', elo: 1500 }, { villageSize: 4 });
  for (const id of ['b', 'c', 'd']) mgr.createOrJoinRoom('SEC-1', { id, name: id, avatar: '🙂', elo: 1500 });
  assert.equal(
    startPast(mgr, 'SEC-1', 'a', { customRoles: { a: 'villager', b: 'werewolf', c: 'seer', d: 'villager' } }).ok,
    true
  );

  // Night: living wolf cannot send public chat
  const nightChat = mgr.postChat('SEC-1', {
    id: 'c_night',
    senderId: 'b',
    senderName: 'B',
    text: 'wolf chat leak',
    timestamp: Date.now(),
    isGhost: false,
  });
  assert.equal(nightChat.ok, false);

  // Day: living player sending spoofed ghost prefix or isGhost: true gets stripped to living senderName
  mgr.getMatchState('SEC-1')!.phase = 'day_discussion';
  const spoofChat = mgr.postChat('SEC-1', {
    id: 'c_spoof',
    senderId: 'a',
    senderName: '👻 A',
    text: 'fake ghost',
    timestamp: Date.now(),
    isGhost: true,
  });
  assert.equal(spoofChat.ok, true);
  if (spoofChat.ok) {
    assert.equal(spoofChat.message.isGhost, false);
    assert.equal(spoofChat.message.senderName, 'A');
  }

  // Replaying an already-accepted chat id at night must hit the same night gate (no dedupe bypass)
  mgr.getMatchState('SEC-1')!.phase = 'night';
  const replay = mgr.postChat('SEC-1', {
    id: 'c_spoof',
    senderId: 'a',
    senderName: 'A',
    text: 'fake ghost',
    timestamp: Date.now(),
    isGhost: false,
  });
  assert.equal(replay.ok, false);

  // Same-lang setParticipantLang does not bump room.version
  const firstLang = mgr.setParticipantLang('SEC-1', 'a', 'en');
  assert.equal(firstLang.ok, true);
  const vBefore = mgr.getRoom('SEC-1')!.version;
  mgr.setParticipantLang('SEC-1', 'a', 'en');
  assert.equal(mgr.getRoom('SEC-1')!.version, vBefore);
});

test('C-4/H-4 mid-match mutations rejected, H-3 voluntary leave excluded from consensus, U-1 clears living poses, M-7 waiting lobby respects guest grace', () => {
  const mgr = new RealtimeRoomManager({
    hostDisconnectGraceMs: 10_000,
    participantDisconnectGraceMs: 25_000,
    emptyMatchGraceMs: 60_000,
  });
  const t0 = 1_701_000_000_000;

  // M-7: Waiting lobby with Host + Guest both disconnected must survive past hostDisconnectGraceMs (10s) until guest grace (25s)
  mgr.createOrJoinRoom('WAIT-M7', { id: 'h', name: 'Host', avatar: '👑', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom('WAIT-M7', { id: 'g', name: 'Guest', avatar: '🙂', elo: 1500 });
  mgr.leaveRoom('WAIT-M7', 'h', { isDisconnect: true, now: t0 });
  mgr.leaveRoom('WAIT-M7', 'g', { isDisconnect: true, now: t0 + 2_000 });
  const at11s = mgr.tickRoom('WAIT-M7', t0 + 11_000);
  assert.equal(at11s.deleted, undefined);
  assert.ok(mgr.getRoom('WAIT-M7'), 'waiting lobby must survive past 10s host grace while guest has 25s grace');
  // Nobody connected: the lobby and its seats wait for the empty-lobby limit (10 min after the last drop)
  assert.equal(mgr.tickRoom('WAIT-M7', t0 + 28_000).deleted, undefined);
  assert.equal(mgr.tickRoom('WAIT-M7', t0 + 602_000).deleted, true);

  // C-4/H-4 + H-3 + U-1 + M-2 + L-1
  mgr.createOrJoinRoom('GUARD-1', { id: 'p1', name: 'P1', avatar: '👑', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom('GUARD-1', { id: 'p2', name: 'P2', avatar: '🐺', elo: 1500 });
  mgr.createOrJoinRoom('GUARD-1', { id: 'p3', name: 'P3', avatar: '🔮', elo: 1500 });
  mgr.createOrJoinRoom('GUARD-1', { id: 'p4', name: 'P4', avatar: '🧑‍🌾', elo: 1500 });
  assert.equal(
    startPast(mgr, 'GUARD-1', 'p1', {
      now: t0,
      customRoles: { p1: 'villager', p2: 'werewolf', p3: 'seer', p4: 'villager' },
    }).ok,
    true
  );

  // C-4/H-4: mid-match mutations rejected
  assert.equal(startPast(mgr, 'GUARD-1', 'p1', { now: t0 + 10 }).ok, false);
  assert.equal(mgr.addBot('GUARD-1', 'p1').ok, false);
  assert.equal(mgr.fillBots('GUARD-1', 'p1').ok, false);
  assert.equal(mgr.updateConfig('GUARD-1', 'p1', { villageSize: 8 }).ok, false);

  // Advance Night 1 -> Dawn (kill p4 so p4 is Ghost)
  mgr.submitNightAction('GUARD-1', 'p2', { actionType: 'wolf_bite', targetId: 'p4' }, t0 + 50);
  let tCur = mgr.getMatchState('GUARD-1')!.phaseEndsAt + 1;
  mgr.tickRoom('GUARD-1', tCur);
  tCur = mgr.getMatchState('GUARD-1')!.phaseEndsAt + 1;
  mgr.tickRoom('GUARD-1', tCur);
  assert.equal(mgr.getMatchState('GUARD-1')?.phase, 'day_discussion');

  // M-2 & L-1: ±52 pose accepted and fetched via O(1) getPlayerPose; ghost pose set too
  const p1Pose = mgr.updatePlayerPose(
    'GUARD-1',
    'p1',
    { x: 48.5, y: 2, z: -51.5, yaw: 0.3, stance: 'standing', isRoaming: true },
    tCur + 10
  );
  assert.equal(p1Pose.ok, true);
  assert.equal(mgr.getPlayerPose('GUARD-1', 'p1', tCur + 20)?.x, 48.5);
  assert.equal(mgr.getPlayerPose('GUARD-1', 'p1', tCur + 20)?.z, -51.5);
  mgr.updatePlayerPose(
    'GUARD-1',
    'p4',
    { x: 5, y: 4, z: 5, yaw: 0, stance: 'ghost', isRoaming: true, isGhost: true },
    tCur + 15
  );

  // H-3: p3 voluntarily leaves -> no longer counted in connected living humans for day_ready consensus
  mgr.leaveRoom('GUARD-1', 'p3', { isDisconnect: false, now: tCur + 30 });
  const viewAfterLeave = mgr.getMatchViewForUser('GUARD-1', 'p1', tCur + 40)!;
  assert.equal(viewAfterLeave.dayReadyRequiredCount, 2, 'only p1 and p2 remain connected living humans');

  assert.equal(mgr.submitDayReady('GUARD-1', 'p1', true, tCur + 50).ok, true);
  const readyRes = mgr.submitDayReady('GUARD-1', 'p2', true, tCur + 60);
  assert.equal(readyRes.ok, true);
  if (readyRes.ok) assert.equal(readyRes.transitioned, true);
  assert.equal(mgr.getMatchState('GUARD-1')?.phase, 'day_voting');

  // U-1: transitioning from Day Voting -> Night 2 clears living pose (p1) while preserving Ghost pose (p4)
  tCur = mgr.getMatchState('GUARD-1')!.phaseEndsAt + 1;
  mgr.tickRoom('GUARD-1', tCur);
  assert.equal(mgr.getMatchState('GUARD-1')?.phase, 'night');
  assert.equal(mgr.getPlayerPose('GUARD-1', 'p1', tCur + 10), null, 'U-1: living pose cleared on beginNewNight');
  assert.ok(mgr.getPlayerPose('GUARD-1', 'p4', tCur + 10), 'Ghost pose preserved across night transition');
});

test('room map is host-owned: stored on create, ignored from guests, broadcast to every viewer and kept through match start', () => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('MAP-1', { id: 'host', name: 'Host', avatar: '🐺', elo: 1500 }, { villageSize: 4, mapBiome: 'hoi_an' });
  // Guest brings its own (different) Title-screen map; the room's map must win.
  mgr.createOrJoinRoom('MAP-1', { id: 'g1', name: 'G1', avatar: '🛡️', elo: 1500 }, { mapBiome: 'ha_long' });
  assert.equal(mgr.getRoom('MAP-1')?.mapBiome, 'hoi_an');
  assert.equal(mgr.getSanitizedRoomForUser('MAP-1', 'g1')?.mapBiome, 'hoi_an');

  assert.equal(mgr.updateConfig('MAP-1', 'g1', { mapBiome: 'cau_vang' }).ok, false);
  assert.equal(mgr.getRoom('MAP-1')?.mapBiome, 'hoi_an');
  mgr.updateConfig('MAP-1', 'host', { mapBiome: 'nope' });
  assert.equal(mgr.getRoom('MAP-1')?.mapBiome, 'hoi_an');
  mgr.updateConfig('MAP-1', 'host', { mapBiome: 'cau_vang' });
  assert.equal(mgr.getSanitizedRoomForUser('MAP-1', 'host')?.mapBiome, 'cau_vang');

  mgr.fillBots('MAP-1', 'host');
  assert.equal(startPast(mgr, 'MAP-1', 'host').ok, true);
  const guestView = mgr.getSanitizedRoomForUser('MAP-1', 'g1')!;
  assert.equal(guestView.mapBiome, 'cau_vang');
  assert.equal(mgr.updateConfig('MAP-1', 'host', { mapBiome: 'ha_long' }).ok, false);
});

test('rooms default to san_dinh and reject invalid create-time maps', () => {
  const mgr = new RealtimeRoomManager();
  assert.equal(mgr.createOrJoinRoom('MAP-2', { id: 'h', name: 'H', avatar: '🐺', elo: 1500 }, { mapBiome: 'bogus' }).ok, true);
  assert.equal(mgr.getRoom('MAP-2')?.mapBiome, 'san_dinh');
});

test('startMatch clears the previous match chat (public and ghost)', () => {
  const mgr = new RealtimeRoomManager();
  for (let i = 0; i < 5; i++) mgr.createOrJoinRoom('CLR-1', { id: `u${i}`, name: `N${i}`, avatar: 'x', elo: 1 }, i === 0 ? { villageSize: 5 } : undefined);
  assert.equal(startPast(mgr, 'CLR-1', 'u0', { now: 1e12 }).ok, true);
  const m = mgr.getMatchState('CLR-1')!;
  m.players[3].isAlive = false;
  assert.equal(mgr.postChat('CLR-1', { id: 'g1', senderId: 'u3', senderName: 'N3', text: 'ghost old', timestamp: 1, isGhost: true }).ok, true);
  m.phase = 'day_discussion';
  assert.equal(mgr.postChat('CLR-1', { id: 'p1', senderId: 'u1', senderName: 'N1', text: 'public old', timestamp: 2 }).ok, true);
  m.phase = 'game_over';
  assert.equal(startPast(mgr, 'CLR-1', 'u0', { now: 2e12 }).ok, true);
  for (const id of ['u1', 'u3']) assert.deepEqual(mgr.getSanitizedRoomForUser('CLR-1', id)!.chatMessages, []);
});

test('withLive({silent:true}) applies a change without bumping room version/updatedAt', () => {
  const mgr = new RealtimeRoomManager();
  for (let i = 0; i < 4; i++) mgr.createOrJoinRoom('SIL-1', { id: `u${i}`, name: `N${i}`, avatar: 'x', elo: 1 }, i === 0 ? { villageSize: 4 } : undefined);
  assert.equal(startPast(mgr, 'SIL-1', 'u0', { now: 1e12 }).ok, true);
  const v0 = mgr.getRoom('SIL-1')!.version;
  const u0 = mgr.getRoom('SIL-1')!.updatedAt;
  assert.equal(mgr.withLive('SIL-1', (_r, m) => { m.nightActions.seerTargetId = 'u1'; return true; }, { silent: true }), true);
  assert.equal(mgr.getRoom('SIL-1')!.version, v0);
  assert.equal(mgr.getRoom('SIL-1')!.updatedAt, u0);
  assert.equal(mgr.getMatchState('SIL-1')!.nightActions.seerTargetId, 'u1', 'the change itself is kept');
  mgr.withLive('SIL-1', () => true);
  assert.equal(mgr.getRoom('SIL-1')!.version, (v0 ?? 0) + 1, 'default behaviour unchanged');
});

test('joining again with a new outfit changes only the outfit: no message, same host, no closed room reopened', () => {
  const mgr = new RealtimeRoomManager();
  const host = { id: 'u1', name: 'Host', avatar: '🐺', elo: 1500 };
  const guest = { id: 'u2', name: 'Guest', avatar: '🔮', elo: 1500 };
  mgr.createOrJoinRoom('WOLF-HATS', host, { avatarConfig: { hat: 'witch', cloakColor: 1 } });
  mgr.createOrJoinRoom('WOLF-HATS', guest, { avatarConfig: { hat: 'witch', cloakColor: 1 } });
  const before = mgr.getRoom('WOLF-HATS')!;
  assert.ok(mgr.createOrJoinRoom('WOLF-HATS', guest, { createIfMissing: false, avatarConfig: { hat: 'pirate', cloakColor: 2 } }).ok);
  const room = mgr.getRoom('WOLF-HATS')!;
  assert.equal(room.participants[1].hat, 'pirate');
  assert.equal(room.hostId, 'u1');
  assert.equal(room.participants.length, before.participants.length);
  assert.deepEqual(room.chatMessages, before.chatMessages);
  assert.equal(mgr.createOrJoinRoom('WOLF-GONE', guest, { createIfMissing: false, avatarConfig: { hat: 'pirate' } }).ok, false);
  assert.ok(!mgr.getRoom('WOLF-GONE'));
});

// Waiting-lobby limits for a phone that was locked, or whose player went to another app to send the code.
const lobbyOfTwo = (code: string, t0: number) => {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom(code, { id: 'h', name: 'Host', avatar: '👑', elo: 1500 }, { villageSize: 6 });
  mgr.createOrJoinRoom(code, { id: 'g', name: 'Guest', avatar: '🙂', elo: 1500 });
  mgr.markActive(code, 'h', t0);
  const ids = () => mgr.getRoom(code)?.participants.map((p) => p.id);
  return { mgr, ids, host: () => mgr.getRoom(code)?.hostId };
};

test('lobby: a dropped guest keeps the chair for 3 minutes, and a match started meanwhile deals them in', () => {
  const t0 = Date.now();
  const { mgr, ids } = lobbyOfTwo('AWAY-G', t0);
  mgr.leaveRoom('AWAY-G', 'g', { isDisconnect: true, now: t0 });
  mgr.tickRoom('AWAY-G', t0 + 179_000);
  assert.deepEqual(ids(), ['h', 'g']);
  mgr.tickRoom('AWAY-G', t0 + 180_000);
  assert.deepEqual(ids(), ['h']);

  const two = lobbyOfTwo('AWAY-S', t0);
  two.mgr.leaveRoom('AWAY-S', 'g', { isDisconnect: true, now: t0 });
  two.mgr.fillBots('AWAY-S', 'h');
  assert.equal(startPast(two.mgr, 'AWAY-S', 'h', { now: t0 + 40_000 }).ok, true);
  assert.ok(two.mgr.getMatchState('AWAY-S')!.players.some((p) => p.id === 'g' && !p.isBot));
});

test('lobby: the host role moves only after 60 s away, and the old host keeps a chair', () => {
  const t0 = Date.now();
  const { mgr, ids, host } = lobbyOfTwo('AWAY-H', t0);
  mgr.leaveRoom('AWAY-H', 'h', { isDisconnect: true, now: t0 });
  assert.equal(mgr.getNextTickAt(t0), t0 + 60_000);
  mgr.tickRoom('AWAY-H', t0 + 59_000);
  assert.equal(host(), 'h');
  const moved = mgr.tickRoom('AWAY-H', t0 + 60_000);
  assert.equal(moved.hostChanged?.reason, 'disconnected');
  assert.equal(host(), 'g');
  assert.deepEqual(ids(), ['h', 'g']);
});

test('lobby: a friend who joins while the host is away for 40 s does not take the room over early', () => {
  const t0 = Date.now();
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('SOLO-H', { id: 'h', name: 'Host', avatar: '👑', elo: 1500 });
  mgr.leaveRoom('SOLO-H', 'h', { isDisconnect: true, now: t0 });
  mgr.tickRoom('SOLO-H', t0 + 40_000);
  assert.equal(mgr.createOrJoinRoom('SOLO-H', { id: 'f', name: 'Friend', avatar: '🙂', elo: 1500 }, { createIfMissing: false, now: t0 + 40_000 }).ok, true);
  mgr.tickRoom('SOLO-H', t0 + 99_000);
  assert.equal(mgr.getRoom('SOLO-H')!.hostId, 'h');
  mgr.tickRoom('SOLO-H', t0 + 100_000);
  assert.equal(mgr.getRoom('SOLO-H')!.hostId, 'f');
});

test('lobby: a friend arriving 5 minutes into an empty room restarts the absent host clocks', () => {
  const t0 = Date.now();
  const at = t0 + 300_000;
  const setUp = (code: string) => {
    const mgr = new RealtimeRoomManager();
    mgr.createOrJoinRoom(code, { id: 'h', name: 'Host', avatar: '👑', elo: 1500 });
    mgr.leaveRoom(code, 'h', { isDisconnect: true, now: t0 });
    mgr.tickRoom(code, at - 1000);
    mgr.createOrJoinRoom(code, { id: 'f', name: 'Friend', avatar: '🙂', elo: 1500 }, { createIfMissing: false, now: at });
    mgr.tickRoom(code, at);
    return mgr;
  };
  const host = (mgr: RealtimeRoomManager, code: string) => mgr.getRoom(code)!.hostId;
  const ids = (mgr: RealtimeRoomManager, code: string) => mgr.getRoom(code)!.participants.map((p) => p.id);

  const back = setUp('LATE-1');
  assert.equal(host(back, 'LATE-1'), 'h');
  back.createOrJoinRoom('LATE-1', { id: 'h', name: 'Host', avatar: '👑', elo: 1500 }, { now: at + 30_000 });
  back.tickRoom('LATE-1', at + 200_000);
  assert.equal(host(back, 'LATE-1'), 'h');
  assert.deepEqual(ids(back, 'LATE-1'), ['h', 'f']);

  const never = setUp('LATE-2');
  never.tickRoom('LATE-2', at + 59_000);
  assert.equal(host(never, 'LATE-2'), 'h');
  never.tickRoom('LATE-2', at + 60_000);
  assert.equal(host(never, 'LATE-2'), 'f');
  assert.deepEqual(ids(never, 'LATE-2'), ['h', 'f']);
  never.tickRoom('LATE-2', at + 180_000);
  assert.deepEqual(ids(never, 'LATE-2'), ['f']);
});

test('lobby with nobody connected: joinable and unlisted for 10 minutes, then gone with no timer left', () => {
  const t0 = Date.now();
  const { mgr, ids } = lobbyOfTwo('EMPTY-1', t0);
  assert.equal(mgr.listOpenRooms().length, 1);
  mgr.leaveRoom('EMPTY-1', 'g', { isDisconnect: true, now: t0 });
  mgr.leaveRoom('EMPTY-1', 'h', { isDisconnect: true, now: t0 + 1000 });
  assert.equal(mgr.listOpenRooms().length, 0);
  // Ticks at whatever the manager asks for: it must reach the deadline, never spin on a past one.
  let now = t0 + 1000;
  let wakes = 0;
  while (mgr.getNextTickAt(now) !== null) {
    now = Math.max(now + 1, mgr.getNextTickAt(now)!);
    const res = mgr.tickRoom('EMPTY-1', now);
    if (!res.deleted) assert.deepEqual(ids(), ['h', 'g']);
    assert.ok(++wakes < 5, 'timer keeps firing without work');
  }
  assert.equal(now, t0 + 601_000);
  assert.equal(mgr.getRoom('EMPTY-1'), null);
});

// A person and a bot with one name cannot be told apart in the log, the chat or an AI's pick.
const person = (id: string, name: string) => ({ id, name, avatar: '🙂', elo: 1500 });
function nameTable(villageSize = 8, host = 'Chủ') {
  const mgr = new RealtimeRoomManager();
  mgr.createOrJoinRoom('NAME-1', person('h', host), { villageSize });
  const names = () => mgr.getRoom('NAME-1')!.participants.map((p) => p.name);
  const bots = () => mgr.getRoom('NAME-1')!.participants.filter((p) => p.isBot);
  const distinct = () => new Set(names().map((n) => n.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim())).size === names().length;
  return { mgr, names, bots, distinct };
}

test('a newcomer with a bot\'s name is numbered; the bot keeps it', () => {
  const t = nameTable();
  t.mgr.addBot('NAME-1', 'h');
  const taken = t.bots()[0].name;
  const typed = `  ${taken.toUpperCase().normalize('NFD').replace(' ', '   ')} `;
  assert.ok(t.mgr.createOrJoinRoom('NAME-1', person('u', typed)).ok);
  assert.equal(t.names().at(-1), `${typed.replace(/\s+/g, ' ').trim()} 2`);
  assert.equal(t.bots()[0].name, taken);
  assert.ok(t.distinct());
});

test('a second person with a seated name is numbered, through invisible letters and capitals, and keeps the number', () => {
  const t = nameTable(8, 'Lan Chi');
  t.mgr.createOrJoinRoom('NAME-1', person('u', 'lan\u200B chi'));
  t.mgr.createOrJoinRoom('NAME-1', person('v', 'LAN CHI'));
  assert.deepEqual(t.names(), ['Lan Chi', 'lan chi 2', 'LAN CHI 3']);
  // Coming back to the same room under the same name: the same seat name.
  t.mgr.createOrJoinRoom('NAME-1', person('u', 'lan chi'));
  t.mgr.createOrJoinRoom('NAME-1', person('h', 'Lan Chi'));
  assert.deepEqual(t.names(), ['Lan Chi', 'lan chi 2', 'LAN CHI 3']);
  // A real change of name is taken, numbered only if it must be.
  t.mgr.createOrJoinRoom('NAME-1', person('u', 'Minh'));
  t.mgr.createOrJoinRoom('NAME-1', person('v', 'minh'));
  assert.deepEqual(t.names(), ['Lan Chi', 'Minh', 'minh 2']);
});

test('a new bot never takes a name a person has, whatever the case', () => {
  const t = nameTable(8, 'MINH KHÔI');
  t.mgr.fillBots('NAME-1', 'h');
  assert.ok(t.distinct(), t.names().join(', '));
});

test('twenty seats: every bot has its own name, also after one leaves and another comes', () => {
  const t = nameTable(20, 'Người Lạ');
  t.mgr.fillBots('NAME-1', 'h');
  assert.equal(t.names().length, 20);
  assert.ok(t.distinct(), t.names().join(', '));
  assert.ok(!t.names().some((n) => n.includes('#')), t.names().join(', '));
  t.mgr.updateConfig('NAME-1', 'h', { villageSize: 19 });
  t.mgr.updateConfig('NAME-1', 'h', { villageSize: 20 });
  t.mgr.kickParticipant('NAME-1', 'h', t.bots()[3].id);
  t.mgr.fillBots('NAME-1', 'h');
  assert.equal(t.names().length, 20);
  assert.ok(t.distinct(), t.names().join(', '));
});

test('nobody is renamed during a match; a name already taken gets a number at the next one', () => {
  const t = nameTable(4);
  t.mgr.fillBots('NAME-1', 'h');
  assert.ok(startPast(t.mgr, 'NAME-1', 'h').ok);
  const taken = t.bots()[0].name;
  t.mgr.createOrJoinRoom('NAME-1', person('h', taken));
  assert.equal(t.bots()[0].name, taken);
  t.mgr.getMatchState('NAME-1')!.phase = 'game_over';
  assert.ok(t.mgr.restartMatch('NAME-1', 'h').ok);
  assert.equal(t.bots()[0].name, taken);
  assert.equal(t.names()[0], `${taken} 2`);
  assert.ok(t.distinct());
  assert.deepEqual(t.mgr.getMatchState('NAME-1')!.players.map((p) => p.name), t.names());
});

test('a village name somebody has is drawn again, not numbered, and stays through a reconnect', () => {
  const t = nameTable(20, 'Cu Tèo');
  t.mgr.createOrJoinRoom('NAME-1', person('u', 'Cu Tèo'));
  const drawn = t.names()[1];
  assert.ok(isVillageName(drawn) && drawn !== 'Cu Tèo', drawn);
  // The phone keeps asking for the name it drew: the seat keeps the one it was given.
  t.mgr.createOrJoinRoom('NAME-1', person('u', 'Cu Tèo'));
  assert.deepEqual(t.names(), ['Cu Tèo', drawn]);
  for (let i = 0; i < 18; i++) t.mgr.createOrJoinRoom('NAME-1', person(`p${i}`, 'Cu Tèo'));
  const names = t.names();
  assert.equal(names.length, 20);
  assert.ok(names.every((a, i) => names.every((b, j) => i === j || !readsAlike(a, b))), names.join(', '));
});

test('a whole table offline for two minutes keeps its match and seats; after five it is closed', () => {
  const mgr = new RealtimeRoomManager();
  const t0 = 1_700_900_000_000;
  mgr.createOrJoinRoom('WIFI', { id: 'h1', name: 'One', avatar: 'a', elo: 1500 }, { villageSize: 4 });
  mgr.createOrJoinRoom('WIFI', { id: 'h2', name: 'Two', avatar: 'a', elo: 1500 });
  mgr.fillBots('WIFI', 'h1');
  assert.equal(startPast(mgr, 'WIFI', 'h1', { now: t0 }).ok, true);
  const roleOf = () => mgr.getMatchState('WIFI')!.players.find((p) => p.id === 'h2')!.roleId;
  const role = roleOf();
  for (const id of ['h1', 'h2']) mgr.leaveRoom('WIFI', id, { isDisconnect: true, now: t0 + 1000 });
  assert.equal(mgr.tickRoom('WIFI', t0 + 121_000).deleted ?? false, false, 'the match is gone after two minutes');
  assert.equal(mgr.createOrJoinRoom('WIFI', { id: 'h2', name: 'Two', avatar: 'a', elo: 1500 }, { now: t0 + 122_000 }).ok, true);
  assert.equal(mgr.getRoom('WIFI')!.participants.find((p) => p.id === 'h2')!.connected, true);
  assert.equal(roleOf(), role, 'not the same seat');
  mgr.leaveRoom('WIFI', 'h2', { isDisconnect: true, now: t0 + 130_000 });
  mgr.tickRoom('WIFI', t0 + 130_000 + 299_000);
  assert.ok(mgr.getRoom('WIFI'), 'closed before five minutes were up');
  assert.equal(mgr.tickRoom('WIFI', t0 + 130_000 + 301_000).deleted, true);
});

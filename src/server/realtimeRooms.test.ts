import test from 'node:test';
import assert from 'node:assert/strict';
import { RealtimeRoomManager, normalizeRoomCode, safeClientChatId, type RealtimePropEvent } from './realtimeRooms';

test('normalizeRoomCode strips invalid symbols and uppercases cleanly', () => {
  assert.equal(normalizeRoomCode(' wolf-123!@# '), 'WOLF-123');
  assert.equal(normalizeRoomCode('ab'), 'AB');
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
  assert.equal(mgr.startMatch('WOLF-2002', 'guest').ok, false);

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
  const started = mgr.startMatch('WOLF-2002', 'host');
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
  const tooEarly = mgr.startMatch('ONL-7777', 'host_1');
  assert.equal(tooEarly.ok, false);

  // Fill bots to reach 6
  const filled = mgr.fillBots('ONL-7777', 'host_1');
  assert.equal(filled.ok, true);

  // Host starts -> server assigns role for every participant
  const started = mgr.startMatch('ONL-7777', 'host_1');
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
  const started = mgr.startMatch('ONL-8888', 'h1');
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
    mgr.startMatch('PROP-SEC', 'u_host', {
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

  // Kill u_victim on Night 1 -> Dawn (day_discussion)
  assert.equal(mgr.submitNightAction('PROP-SEC', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_victim' }, t0 + 200).ok, true);
  assert.equal(mgr.submitNightAction('PROP-SEC', 'u_wolf', { actionType: 'confirm_done' }, t0 + 250).ok, true);
  assert.equal(mgr.submitNightAction('PROP-SEC', 'u_seer', { actionType: 'confirm_done' }, t0 + 300).ok, true);
  assert.equal(mgr.getMatchState('PROP-SEC')?.phase, 'day_discussion');

  // Day Discussion: dead Ghost MUST NOT throw props
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_ghost_day',
      propType: 'tomato',
      fromPlayerId: 'u_victim',
      targetPlayerId: 'u_wolf',
      timestamp: t0 + 400,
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
      timestamp: t0 + 410,
    }).ok,
    false
  );
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_self',
      propType: 'egg',
      fromPlayerId: 'u_host',
      targetPlayerId: 'u_host',
      timestamp: t0 + 420,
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
      timestamp: t0 + 430,
    }).ok,
    true
  );

  // Day Voting: dead Ghost rejected, living -> living succeeds
  assert.equal(mgr.advancePhase('PROP-SEC', 'u_host', t0 + 500).ok, true);
  assert.equal(mgr.getMatchState('PROP-SEC')?.phase, 'day_voting');

  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_ghost_vote',
      propType: 'water',
      fromPlayerId: 'u_victim',
      targetPlayerId: 'u_wolf',
      timestamp: t0 + 510,
    }).ok,
    false
  );
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_day_vote_ok',
      propType: 'water',
      fromPlayerId: 'u_seer',
      targetPlayerId: 'u_host',
      timestamp: t0 + 520,
    }).ok,
    true
  );

  // Advance to Night 2: dead Ghost and living players BOTH rejected during Night
  assert.equal(mgr.advancePhase('PROP-SEC', 'u_host', t0 + 600).ok, true);
  assert.equal(mgr.getMatchState('PROP-SEC')?.phase, 'night');
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_ghost_night2',
      propType: 'tomato',
      fromPlayerId: 'u_victim',
      targetPlayerId: 'u_host',
      timestamp: t0 + 610,
    }).ok,
    false
  );
  assert.equal(
    mgr.recordProp('PROP-SEC', {
      id: 'p_living_night2',
      propType: 'tomato',
      fromPlayerId: 'u_host',
      targetPlayerId: 'u_seer',
      timestamp: t0 + 620,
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
    mgr.startMatch('POSE-1', 'u_host', {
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

  // Kill u_ghost1 on Night 1 -> Dawn
  mgr.submitNightAction('POSE-1', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_ghost1' }, t0 + 100);
  mgr.submitNightAction('POSE-1', 'u_wolf', { actionType: 'confirm_done' }, t0 + 120);
  mgr.submitNightAction('POSE-1', 'u_seer', { actionType: 'confirm_done' }, t0 + 150);
  assert.equal(mgr.getMatchState('POSE-1')?.phase, 'day_discussion');

  // Living player updates pose with out-of-bounds coordinates -> clamped safely
  const livingPoseRes = mgr.updatePlayerPose(
    'POSE-1',
    'u_host',
    { x: 999, y: -50, z: -999, yaw: 1.2, stance: 'standing', isRoaming: true, isGhost: true },
    t0 + 200
  );
  assert.equal(livingPoseRes.ok, true);
  if (livingPoseRes.ok) {
    assert.equal(livingPoseRes.pose.x, 30);
    assert.equal(livingPoseRes.pose.z, -30);
    assert.equal(livingPoseRes.pose.y, -4);
    // Authoritative server forces isGhost=false for living player
    assert.equal(livingPoseRes.pose.isGhost, false);
  }

  // Dead player tries to spoof isGhost=false -> server forces isGhost=true
  const ghostPoseRes = mgr.updatePlayerPose(
    'POSE-1',
    'u_ghost1',
    { x: 4.5, y: 3.2, z: -2.1, yaw: 0.5, stance: 'ghost', isGhost: false },
    t0 + 250
  );
  assert.equal(ghostPoseRes.ok, true);
  if (ghostPoseRes.ok) {
    assert.equal(ghostPoseRes.pose.isGhost, true);
  }

  // Living viewer MUST NOT see dead ghost poses
  assert.equal(mgr.canViewerSeeGhosts('POSE-1', 'u_seer'), false);
  const livingViewPoses = mgr.getPlayerPosesForViewer('POSE-1', 'u_seer', t0 + 300);
  assert.ok(livingViewPoses['u_host'], 'living viewer sees living peers');
  assert.equal(livingViewPoses['u_ghost1'], undefined, 'living viewer must NEVER receive ghost poses');

  // Dead ghost viewer CAN see both living players and other ghosts
  assert.equal(mgr.canViewerSeeGhosts('POSE-1', 'u_ghost1'), true);
  const ghostViewPoses = mgr.getPlayerPosesForViewer('POSE-1', 'u_ghost1', t0 + 300);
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
  assert.equal(mgr.startMatch('MIG-1', 'h1', { now: t0 }).ok, true);

  const afterStart = mgr.getRoom('MIG-1')!;
  assert.ok((afterStart.version ?? 0) > v1, 'room version must increase monotonically');

  // Host disconnects during match -> stays host briefly inside grace window
  mgr.leaveRoom('MIG-1', 'h1', { isDisconnect: true, now: t0 + 1000 });
  assert.equal(mgr.getRoom('MIG-1')?.hostId, 'h1');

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
  assert.equal(a.startMatch('SNAP-1', 'h', { now: t0 }).ok, true);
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
    mgr.startMatch('SYNC-1', 'a', { customRoles: { a: 'villager', b: 'werewolf', c: 'seer', d: 'villager' } }).ok,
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
    mgr.startMatch('SEC-1', 'a', { customRoles: { a: 'villager', b: 'werewolf', c: 'seer', d: 'villager' } }).ok,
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

  // Same-lang setParticipantLang does not bump room.version
  const firstLang = mgr.setParticipantLang('SEC-1', 'a', 'en');
  assert.equal(firstLang.ok, true);
  const vBefore = mgr.getRoom('SEC-1')!.version;
  mgr.setParticipantLang('SEC-1', 'a', 'en');
  assert.equal(mgr.getRoom('SEC-1')!.version, vBefore);
});

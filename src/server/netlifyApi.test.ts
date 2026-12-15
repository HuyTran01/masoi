import test from 'node:test';
import assert from 'node:assert/strict';
import netlifyApiHandler, {
  config as netlifyApiConfig,
  resetNetlifyApiTestStore,
} from '../../netlify/functions/api.mts';
import { createApiRouter } from './apiRouter.ts';
import { RealtimeRoomManager } from './realtimeRooms.ts';
import { MemoryStateStore, resolveNetlifyStoreMode } from './stateStore.ts';

function req(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }
): Request {
  const headers: Record<string, string> = { ...(options?.headers || {}) };
  let body: string | undefined;
  if (options?.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  return new Request(`https://masoi.netlify.app${path}`, {
    method: options?.method ?? (body !== undefined ? 'POST' : 'GET'),
    headers,
    body,
  });
}

test('Netlify Blobs store routing isolates deploy previews from production and api.mts binds /api/*', () => {
  assert.equal(netlifyApiConfig.path, '/api/*');
  assert.equal(resolveNetlifyStoreMode({ deploy: { context: 'production' } }), 'site');
  assert.equal(resolveNetlifyStoreMode({ deploy: { context: 'deploy-preview' } }), 'deploy');
  assert.equal(resolveNetlifyStoreMode({ deploy: { context: 'branch-deploy' } }), 'deploy');
  assert.equal(resolveNetlifyStoreMode({ deploy: { context: 'dev' } }), 'deploy');
  assert.equal(resolveNetlifyStoreMode(undefined), 'deploy');
});

test('Netlify Function /api/health and /api/accounts register, login, me, update work end-to-end', async () => {
  resetNetlifyApiTestStore();

  const healthRes = await netlifyApiHandler(req('/api/health'));
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.deepEqual(health, { ok: true, runtime: 'netlify', wsSupported: false });

  // Register account
  const regRes = await netlifyApiHandler(
    req('/api/accounts/register', {
      body: {
        username: 'netlify_wolf',
        password: 'password123',
        displayName: 'Sói Netlify',
        avatar: '🐺',
        region: 'VN',
      },
    })
  );
  assert.equal(regRes.status, 200);
  const reg = await regRes.json();
  assert.equal(reg.ok, true);
  assert.ok(typeof reg.token === 'string' && reg.token.includes('.'));
  assert.equal(reg.account.username, 'netlify_wolf');
  assert.equal('passwordHash' in reg.account, false);

  // /api/accounts/me requires valid Bearer token
  const meFail = await netlifyApiHandler(req('/api/accounts/me'));
  assert.equal(meFail.status, 401);

  const meOk = await netlifyApiHandler(
    req('/api/accounts/me', {
      headers: { authorization: `Bearer ${reg.token}` },
    })
  );
  assert.equal(meOk.status, 200);
  const meData = await meOk.json();
  assert.equal(meData.account.id, reg.account.id);

  // Login fails on wrong password, succeeds on correct password
  const badLogin = await netlifyApiHandler(
    req('/api/accounts/login', {
      body: { username: 'netlify_wolf', password: 'wrongpassword' },
    })
  );
  assert.equal(badLogin.status, 401);

  const goodLogin = await netlifyApiHandler(
    req('/api/accounts/login', {
      body: { username: 'netlify_wolf', password: 'password123' },
    })
  );
  assert.equal(goodLogin.status, 200);
  const loginData = await goodLogin.json();
  assert.equal(loginData.ok, true);

  // Ownership check on /api/accounts/update
  const crossUpdate = await netlifyApiHandler(
    req('/api/accounts/update', {
      headers: { authorization: `Bearer ${loginData.token}` },
      body: { username: 'someone_else', displayName: 'Hacker' },
    })
  );
  assert.equal(crossUpdate.status, 403);

  const selfUpdate = await netlifyApiHandler(
    req('/api/accounts/update', {
      headers: { authorization: `Bearer ${loginData.token}` },
      body: { displayName: 'Sói Vương', elo: 9999, wins: 50 },
    })
  );
  assert.equal(selfUpdate.status, 200);
  const updated = await selfUpdate.json();
  assert.equal(updated.account.displayName, 'Sói Vương');
  assert.equal(updated.account.elo, loginData.account.elo);
  assert.equal(updated.account.wins, 0);

  // Reject acc_ room join with missing authToken (auth bypass guard)
  const accNoTokenRes = await netlifyApiHandler(
    req('/api/rooms/AUTH-01/join', {
      body: {
        user: { id: 'acc_netlify_wolf', name: 'Sói Vương', avatar: '🐺', elo: 1500 },
        villageSize: 4,
      },
    })
  );
  assert.equal(accNoTokenRes.status, 401);
});

test('Netlify Function 2-player Online Room HTTP flow works end-to-end with zero WebSocket', async () => {
  resetNetlifyApiTestStore();

  // Player 1 creates room NET-101
  const j1Res = await netlifyApiHandler(
    req('/api/rooms/NET-101/join', {
      body: {
        user: { id: 'u_p1', name: 'Chủ Phòng', avatar: '🐺', elo: 1620 },
        villageSize: 6,
      },
    })
  );
  assert.equal(j1Res.status, 200);
  const j1 = await j1Res.json();
  assert.equal(j1.ok, true);
  assert.ok(typeof j1.playerSecret === 'string' && j1.playerSecret.length >= 16);
  assert.equal(j1.room.hostId, 'u_p1');

  // Player 2 joins room NET-101
  const j2Res = await netlifyApiHandler(
    req('/api/rooms/NET-101/join', {
      body: {
        user: { id: 'u_p2', name: 'Khách Hai', avatar: '🔮', elo: 1580 },
        createIfMissing: false,
      },
    })
  );
  assert.equal(j2Res.status, 200);
  const j2 = await j2Res.json();
  assert.equal(j2.ok, true);
  assert.equal(j2.room.participants.length, 2);

  // Room list shows NET-101
  const listRes = await netlifyApiHandler(req('/api/rooms'));
  const listData = await listRes.json();
  assert.equal(listData.ok, true);
  assert.equal(listData.rooms.some((r: { code: string }) => r.code === 'NET-101'), true);

  // State & action strictly reject missing/wrong x-room-player-secret
  const unauthState = await netlifyApiHandler(req('/api/rooms/NET-101/state?userId=u_p2'));
  assert.equal(unauthState.status, 403);
  const badAction = await netlifyApiHandler(
    req('/api/rooms/NET-101/action', {
      headers: { 'x-room-player-secret': 'wrong_secret' },
      body: { userId: 'u_p1', action: 'fill_bots' },
    })
  );
  assert.equal(badAction.status, 403);

  // Host fills bots and starts match via HTTP action
  const fillRes = await netlifyApiHandler(
    req('/api/rooms/NET-101/action', {
      headers: { 'x-room-player-secret': j1.playerSecret },
      body: { userId: 'u_p1', action: 'fill_bots' },
    })
  );
  assert.equal(fillRes.status, 200);
  const filled = await fillRes.json();
  assert.equal(filled.room.participants.length, 6);

  const startRes = await netlifyApiHandler(
    req('/api/rooms/NET-101/action', {
      headers: { 'x-room-player-secret': j1.playerSecret },
      body: { userId: 'u_p1', action: 'start' },
    })
  );
  assert.equal(startRes.status, 200);
  const started = await startRes.json();
  assert.equal(started.room.status, 'in_match');
  assert.equal(started.matchView.phase, 'night');
  assert.equal(started.matchView.round, 1);

  // Player 2 polls /state -> receives sanitized matchView without leaking non-packmate roles
  const p2StateRes = await netlifyApiHandler(
    req('/api/rooms/NET-101/state?userId=u_p2', {
      headers: { 'x-room-player-secret': j2.playerSecret },
    })
  );
  assert.equal(p2StateRes.status, 200);
  const p2State = await p2StateRes.json();
  assert.equal(p2State.ok, true);
  assert.equal(p2State.unchanged, false);
  assert.equal(p2State.room.status, 'in_match');
  assert.equal(p2State.matchView.phase, 'night');

  // Conditional `since` poll returns unchanged: true when nothing changed
  const unchangedRes = await netlifyApiHandler(
    req(`/api/rooms/NET-101/state?userId=u_p2&since=${p2State.room.updatedAt}`, {
      headers: { 'x-room-player-secret': j2.playerSecret },
    })
  );
  const unchanged = await unchangedRes.json();
  assert.equal(unchanged.ok, true);
  assert.equal(unchanged.unchanged, true);

  // Living players cannot chat publicly at Night (400), and throwing prop at Night is rejected with 403!
  const chatRes = await netlifyApiHandler(
    req('/api/rooms/NET-101/action', {
      headers: { 'x-room-player-secret': j1.playerSecret },
      body: {
        userId: 'u_p1',
        action: 'chat',
        message: { id: 'http_msg_1', senderName: 'Chủ Phòng', text: 'Chào làng qua HTTP!' },
      },
    })
  );
  assert.equal(chatRes.status, 400);

  const nightPropRes = await netlifyApiHandler(
    req('/api/rooms/NET-101/action', {
      headers: { 'x-room-player-secret': j2.playerSecret },
      body: {
        userId: 'u_p2',
        action: 'prop',
        event: { id: 'http_prop_night_blocked', propType: 'rose', targetPlayerId: 'u_p1' },
      },
    })
  );
  assert.equal(nightPropRes.status, 403);

  const p1Poll = await (
    await netlifyApiHandler(
      req('/api/rooms/NET-101/state?userId=u_p1', {
        headers: { 'x-room-player-secret': j1.playerSecret },
      })
    )
  ).json();
  assert.equal(p1Poll.room.chatMessages.some((m: { id: string }) => m.id === 'http_msg_1'), false);
  assert.equal(
    p1Poll.recentProps.some((e: { id: string }) => e.id === 'http_prop_night_blocked'),
    false
  );

  // Test kick detection over HTTP polling on a waiting room
  const kickRoomP1 = await (
    await netlifyApiHandler(
      req('/api/rooms/NET-KICK/join', {
        body: { user: { id: 'k_host', name: 'Host', avatar: '🐺', elo: 1500 }, villageSize: 4 },
      })
    )
  ).json();
  const kickRoomP2 = await (
    await netlifyApiHandler(
      req('/api/rooms/NET-KICK/join', {
        body: { user: { id: 'k_guest', name: 'Guest', avatar: '🛡️', elo: 1500 }, createIfMissing: false },
      })
    )
  ).json();

  const kickRes = await netlifyApiHandler(
    req('/api/rooms/NET-KICK/action', {
      headers: { 'x-room-player-secret': kickRoomP1.playerSecret },
      body: { userId: 'k_host', action: 'kick', targetId: 'k_guest' },
    })
  );
  assert.equal(kickRes.status, 200);

  const kickedPoll = await (
    await netlifyApiHandler(
      req('/api/rooms/NET-KICK/state?userId=k_guest', {
        headers: { 'x-room-player-secret': kickRoomP2.playerSecret },
      })
    )
  ).json();
  assert.equal(kickedPoll.kicked, true);
});

test('Netlify Function /api/gm-rooms enforces hostSecret and playerToken 403/200 security', async () => {
  resetNetlifyApiTestStore();

  // Host creates physical_cards GM room
  const syncRes = await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/sync', {
      body: {
        hostId: 'gm_owner_1',
        deckMode: 'physical_cards',
        status: 'setup',
        playerCount: 4,
      },
    })
  );
  assert.equal(syncRes.status, 200);
  const syncData = await syncRes.json();
  assert.equal(syncData.ok, true);
  assert.ok(typeof syncData.hostSecret === 'string' && syncData.hostSecret.length === 32);

  // GET /host without secret or wrong secret -> 403; with right secret -> 200
  assert.equal((await netlifyApiHandler(req('/api/gm-rooms/GM-NET1/host'))).status, 403);
  assert.equal(
    (
      await netlifyApiHandler(
        req('/api/gm-rooms/GM-NET1/host', {
          headers: { 'x-gm-host-secret': 'wrong_secret' },
        })
      )
    ).status,
    403
  );
  const hostOk = await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/host', {
      headers: { 'x-gm-host-secret': syncData.hostSecret },
    })
  );
  assert.equal(hostOk.status, 200);

  // Unauthorized host sync rejected with 403
  const hijackSync = await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/sync', {
      headers: { 'x-gm-host-secret': 'wrong_secret' },
      body: { hostId: 'gm_owner_1', round: 2 },
    })
  );
  assert.equal(hijackSync.status, 403);

  // Player joins -> receives playerToken + isolated view
  const joinRes = await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/join', {
      body: { user: { id: 'gm_p1', name: 'Minh Anh' } },
    })
  );
  assert.equal(joinRes.status, 200);
  const joinData = await joinRes.json();
  assert.equal(joinData.ok, true);
  assert.ok(typeof joinData.playerToken === 'string' && joinData.playerToken.length === 24);

  // Player endpoints strictly require matching x-gm-player-token (403 vs 200)
  assert.equal((await netlifyApiHandler(req('/api/gm-rooms/GM-NET1/player/gm_p1'))).status, 403);
  assert.equal(
    (
      await netlifyApiHandler(
        req('/api/gm-rooms/GM-NET1/self-role', {
          headers: { 'x-gm-player-token': 'bad_token' },
          body: { userId: 'gm_p1', roleId: 'seer' },
        })
      )
    ).status,
    403
  );

  const selfOk = await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/self-role', {
      headers: { 'x-gm-player-token': joinData.playerToken },
      body: { userId: 'gm_p1', roleId: 'seer' },
    })
  );
  assert.equal(selfOk.status, 200);
  const selfData = await selfOk.json();
  assert.equal(selfData.view.mySeat.roleId, 'seer');

  const viewOk = await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/player/gm_p1', {
      headers: { 'x-gm-player-token': joinData.playerToken },
    })
  );
  assert.equal(viewOk.status, 200);

  // [GM-LEAK-2] Unjoined/unknown userId without a valid playerToken ALWAYS gets 403 (never bypasses auth)
  assert.equal(
    (await netlifyApiHandler(req('/api/gm-rooms/GM-NET1/player/unjoined_user'))).status,
    403
  );
  assert.equal(
    (
      await netlifyApiHandler(
        req('/api/gm-rooms/GM-NET1/self-role', {
          body: { userId: 'unjoined_user', roleId: 'seer' },
        })
      )
    ).status,
    403
  );
  assert.equal(
    (
      await netlifyApiHandler(
        req('/api/gm-rooms/GM-NET1/leave', {
          body: { userId: 'unjoined_user' },
        })
      )
    ).status,
    403
  );

  // Leave fails with bad token, succeeds with valid token
  assert.equal(
    (
      await netlifyApiHandler(
        req('/api/gm-rooms/GM-NET1/leave', {
          headers: { 'x-gm-player-token': 'bad_token' },
          body: { userId: 'gm_p1' },
        })
      )
    ).status,
    403
  );
  assert.equal(
    (
      await netlifyApiHandler(
        req('/api/gm-rooms/GM-NET1/leave', {
          headers: { 'x-gm-player-token': joinData.playerToken },
          body: { userId: 'gm_p1' },
        })
      )
    ).status,
    200
  );

  // [GM-LEAK-1] GET /api/gm-rooms lists setup rooms and hides in_match rooms
  const listSetup = await (await netlifyApiHandler(req('/api/gm-rooms'))).json();
  assert.equal(listSetup.rooms.some((r: { code: string }) => r.code === 'GM-NET1'), true);
  await netlifyApiHandler(
    req('/api/gm-rooms/GM-NET1/sync', {
      headers: { 'x-gm-host-secret': syncData.hostSecret },
      body: { hostId: 'gm_owner_1', status: 'in_match', phase: 'night', round: 1 },
    })
  );
  const listLive = await (await netlifyApiHandler(req('/api/gm-rooms'))).json();
  assert.equal(listLive.rooms.some((r: { code: string }) => r.code === 'GM-NET1'), false);
});

test('HTTP apiRouter enforces prop anti-cheat (403, no onRoomMutated) and zero-leak ghostNightState on Netlify serverless store', async () => {
  const store = new MemoryStateStore();
  const mutatedEvents: Array<{ code: string; kind: string }> = [];
  const router = createApiRouter({
    store,
    isNetlify: true,
    persistRooms: true,
    hooks: {
      onRoomMutated(code, kind) {
        mutatedEvents.push({ code, kind });
      },
    },
  });

  // Seed deterministic 5-player room directly into persisted store (simulating Netlify Blobs)
  const seedMgr = new RealtimeRoomManager();
  const now = Date.now();
  seedMgr.createOrJoinRoom('NET-PROP', { id: 'u_host', name: 'Host', avatar: '👑', elo: 1600 }, { villageSize: 5 });
  seedMgr.createOrJoinRoom('NET-PROP', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1550 });
  seedMgr.createOrJoinRoom('NET-PROP', { id: 'u_seer', name: 'Seer', avatar: '🔮', elo: 1550 });
  seedMgr.createOrJoinRoom('NET-PROP', { id: 'u_vil', name: 'Villager', avatar: '🧑‍🌾', elo: 1500 });
  seedMgr.createOrJoinRoom('NET-PROP', { id: 'u_ghost', name: 'Ghost', avatar: '👻', elo: 1500 });

  const hostSecret = seedMgr.getOrIssuePlayerSecret('NET-PROP', 'u_host');
  const wolfSecret = seedMgr.getOrIssuePlayerSecret('NET-PROP', 'u_wolf');
  const seerSecret = seedMgr.getOrIssuePlayerSecret('NET-PROP', 'u_seer');
  const ghostSecret = seedMgr.getOrIssuePlayerSecret('NET-PROP', 'u_ghost');

  assert.equal(
    seedMgr.startMatch('NET-PROP', 'u_host', {
      now,
      customRoles: {
        u_host: 'villager',
        u_wolf: 'werewolf',
        u_seer: 'seer',
        u_vil: 'villager',
        u_ghost: 'villager',
      },
    }).ok,
    true
  );

  const vilSecret = seedMgr.getOrIssuePlayerSecret('NET-PROP', 'u_vil');

  // Kill u_ghost on Night 1 -> Dawn (day_discussion) via deadline ticks (2B)
  assert.equal(seedMgr.submitNightAction('NET-PROP', 'u_wolf', { actionType: 'wolf_bite', targetId: 'u_ghost' }, now).ok, true);
  assert.equal(seedMgr.submitNightAction('NET-PROP', 'u_wolf', { actionType: 'confirm_done' }, now).ok, true);
  let tCur = seedMgr.getMatchState('NET-PROP')!.phaseEndsAt + 1;
  seedMgr.tickRoom('NET-PROP', tCur);
  assert.equal(seedMgr.submitNightAction('NET-PROP', 'u_seer', { actionType: 'confirm_done' }, tCur).ok, true);
  tCur = seedMgr.getMatchState('NET-PROP')!.phaseEndsAt + 1;
  seedMgr.tickRoom('NET-PROP', tCur);
  assert.equal(seedMgr.getMatchState('NET-PROP')?.phase, 'day_discussion');

  await store.setJSON('rooms/NET-PROP/state', seedMgr.exportSnapshot('NET-PROP'));

  // 1. Dead Ghost throwing prop during Day Discussion -> HTTP 403 and NO onRoomMutated!
  const ghostDayProp = await router.handleRequest(
    req('/api/rooms/NET-PROP/action', {
      headers: { 'x-room-player-secret': ghostSecret },
      body: {
        userId: 'u_ghost',
        action: 'prop',
        event: { id: 'p_ghost_day', propType: 'tomato', targetPlayerId: 'u_wolf' },
      },
    }),
    { now: tCur }
  );
  assert.equal(ghostDayProp.status, 403);
  assert.equal((await ghostDayProp.json()).ok, false);
  assert.equal(mutatedEvents.length, 0);

  // 2. Living player throwing at dead Ghost or at self during Day Discussion -> HTTP 403 and NO onRoomMutated!
  const hitDeadProp = await router.handleRequest(
    req('/api/rooms/NET-PROP/action', {
      headers: { 'x-room-player-secret': hostSecret },
      body: {
        userId: 'u_host',
        action: 'prop',
        event: { id: 'p_hit_dead', propType: 'rose', targetPlayerId: 'u_ghost' },
      },
    }),
    { now: tCur }
  );
  assert.equal(hitDeadProp.status, 403);

  const selfProp = await router.handleRequest(
    req('/api/rooms/NET-PROP/action', {
      headers: { 'x-room-player-secret': hostSecret },
      body: {
        userId: 'u_host',
        action: 'prop',
        event: { id: 'p_self', propType: 'egg', targetPlayerId: 'u_host' },
      },
    }),
    { now: tCur }
  );
  assert.equal(selfProp.status, 403);
  assert.equal(mutatedEvents.length, 0);

  // 3. Living player throwing at another living player during Day Discussion -> HTTP 200 + onRoomMutated('prop')!
  const okDayProp = await router.handleRequest(
    req('/api/rooms/NET-PROP/action', {
      headers: { 'x-room-player-secret': hostSecret },
      body: {
        userId: 'u_host',
        action: 'prop',
        event: { id: 'p_day_ok', propType: 'rose', targetPlayerId: 'u_seer' },
      },
    }),
    { now: tCur }
  );
  assert.equal(okDayProp.status, 200);
  const okDayBody = await okDayProp.json();
  assert.equal(okDayBody.ok, true);
  assert.equal(okDayBody.recentProps.some((e: { id: string }) => e.id === 'p_day_ok'), true);
  assert.deepEqual(mutatedEvents, [{ code: 'NET-PROP', kind: 'prop' }]);

  // 4. Host unilateral advance_phase rejected (U-2); 100% living consensus day_ready moves to Day Voting (1A)
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': hostSecret },
          body: { userId: 'u_host', action: 'advance_phase' },
        }),
        { now: tCur + 100 }
      )
    ).status,
    400
  );
  for (const [uid, secret] of [
    ['u_host', hostSecret],
    ['u_wolf', wolfSecret],
    ['u_seer', seerSecret],
    ['u_vil', vilSecret],
  ] as const) {
    assert.equal(
      (
        await router.handleRequest(
          req('/api/rooms/NET-PROP/action', {
            headers: { 'x-room-player-secret': secret },
            body: { userId: uid, action: 'day_ready', ready: true },
          }),
          { now: tCur + 120 }
        )
      ).status,
      200
    );
  }
  const voteStateCheck = await (
    await router.handleRequest(
      req('/api/rooms/NET-PROP/state?userId=u_host', {
        headers: { 'x-room-player-secret': hostSecret },
      }),
      { now: tCur + 130 }
    )
  ).json();
  assert.equal(voteStateCheck.matchView.phase, 'day_voting');

  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': ghostSecret },
          body: {
            userId: 'u_ghost',
            action: 'prop',
            event: { id: 'p_ghost_vote', propType: 'water', targetPlayerId: 'u_wolf' },
          },
        }),
        { now: tCur + 150 }
      )
    ).status,
    403
  );
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': seerSecret },
          body: {
            userId: 'u_seer',
            action: 'prop',
            event: { id: 'p_vote_ok', propType: 'water', targetPlayerId: 'u_host' },
          },
        }),
        { now: tCur + 200 }
      )
    ).status,
    200
  );

  // 5. Advance to Night 2 via lazy voting deadline tick: both dead Ghost and living player blocked from props (403),
  // AND Netlify HTTP /state serves omniscient ghostNightState ONLY to u_ghost (null to living u_host/u_seer/u_wolf)!
  const tNight2 = voteStateCheck.matchView.phaseEndsAt + 10;
  const night2State = await (
    await router.handleRequest(
      req('/api/rooms/NET-PROP/state?userId=u_host', {
        headers: { 'x-room-player-secret': hostSecret },
      }),
      { now: tNight2 }
    )
  ).json();
  assert.equal(night2State.matchView.phase, 'night');

  const countBeforeNightProps = mutatedEvents.length;
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': ghostSecret },
          body: {
            userId: 'u_ghost',
            action: 'prop',
            event: { id: 'p_ghost_night', propType: 'tomato', targetPlayerId: 'u_wolf' },
          },
        }),
        { now: tNight2 + 50 }
      )
    ).status,
    403
  );
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': hostSecret },
          body: {
            userId: 'u_host',
            action: 'prop',
            event: { id: 'p_living_night', propType: 'tomato', targetPlayerId: 'u_seer' },
          },
        }),
        { now: tNight2 + 60 }
      )
    ).status,
    403
  );
  assert.equal(mutatedEvents.length, countBeforeNightProps);

  // Wolf picks u_vil and confirms over HTTP -> after step 0 timer expires, Ghost /state receives skillCutscenes, living players get null!
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': wolfSecret },
          body: { userId: 'u_wolf', action: 'night_action', actionType: 'wolf_bite', targetId: 'u_vil' },
        }),
        { now: tNight2 + 100 }
      )
    ).status,
    200
  );
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-PROP/action', {
          headers: { 'x-room-player-secret': wolfSecret },
          body: { userId: 'u_wolf', action: 'night_action', actionType: 'confirm_done' },
        }),
        { now: tNight2 + 150 }
      )
    ).status,
    200
  );

  const tAfterWolfStep = night2State.matchView.phaseEndsAt + 10;
  const ghostStateBody = await (
    await router.handleRequest(
      req('/api/rooms/NET-PROP/state?userId=u_ghost', {
        headers: { 'x-room-player-secret': ghostSecret },
      }),
      { now: tAfterWolfStep }
    )
  ).json();
  const livingStateBody = await (
    await router.handleRequest(
      req('/api/rooms/NET-PROP/state?userId=u_host', {
        headers: { 'x-room-player-secret': hostSecret },
      }),
      { now: tAfterWolfStep }
    )
  ).json();

  assert.equal(livingStateBody.matchView.ghostNightState, null);
  assert.ok(ghostStateBody.matchView.ghostNightState);
  assert.deepEqual(ghostStateBody.matchView.ghostNightState.wakingActorIds, ['u_seer']);
  assert.equal(
    ghostStateBody.matchView.ghostNightState.skillCutscenes.some(
      (c: { kind: string; primaryTargetId: string | null }) =>
        c.kind === 'werewolf' && c.primaryTargetId === 'u_vil'
    ),
    true
  );
});

test('Social and match-history GET routes require the owner token for account ids', async () => {
  resetNetlifyApiTestStore();
  const regRes = await netlifyApiHandler(
    req('/api/accounts/register', {
      body: { username: 'priv_wolf', password: 'password123', displayName: 'Priv', avatar: '🐺', region: 'VN' },
    })
  );
  const reg = await regRes.json();
  const id = reg.account.id as string;
  for (const path of ['/api/social/overview', '/api/social/search', '/api/matches/history']) {
    const anon = await netlifyApiHandler(req(`${path}?userId=${encodeURIComponent(id)}`));
    assert.equal(anon.status, 401, `${path} must reject anonymous access to an account id`);
    const owner = await netlifyApiHandler(
      req(`${path}?userId=${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${reg.token}` } })
    );
    assert.equal(owner.status, 200, `${path} must allow the owner`);
  }
});

test('Concurrent joins on separate Netlify router instances all land in the room (cross-instance lock)', async () => {
  const store = new MemoryStateStore();
  const mk = () => createApiRouter({ store, isNetlify: true, persistRooms: true, disableRateLimits: true });
  const join = (router: ReturnType<typeof mk>, id: string) =>
    router.handleRequest(
      req('/api/rooms/NET-RACE/join', {
        body: { code: 'NET-RACE', user: { id, name: id, avatar: '🙂', elo: 1500 }, villageSize: 8, createIfMissing: true },
      }),
      { now: Date.now() }
    );
  assert.equal((await join(mk(), 'u0')).status, 200);
  const ids = ['u1', 'u2', 'u3', 'u4', 'u5'];
  const results = await Promise.all(ids.map((id) => join(mk(), id)));
  assert.ok(results.every((r) => r.status === 200));
  const snap = await store.getJSON<{ room: { participants: { id: string }[] } }>('rooms/NET-RACE/state');
  assert.deepEqual(
    snap!.room.participants.map((p) => p.id).sort(),
    ['u0', ...ids].sort(),
    'no joining player may be lost to a lost update'
  );
});

test('GET /state with unconfirmed night shard returns unchanged on second poll (no version bump)', async () => {
  const store = new MemoryStateStore();
  const router = createApiRouter({ store, isNetlify: true, persistRooms: true, disableRateLimits: true });
  const now = Date.now();

  const seedMgr = new RealtimeRoomManager();
  seedMgr.createOrJoinRoom('NET-SHARD', { id: 'u_host', name: 'Host', avatar: '🙂', elo: 1500 }, { villageSize: 4 });
  seedMgr.createOrJoinRoom('NET-SHARD', { id: 'u_wolf', name: 'Wolf', avatar: '🐺', elo: 1500 });
  seedMgr.createOrJoinRoom('NET-SHARD', { id: 'u_seer', name: 'Seer', avatar: '🔮', elo: 1500 });
  seedMgr.createOrJoinRoom('NET-SHARD', { id: 'u_vil', name: 'Vil', avatar: '🧑‍🌾', elo: 1500 });
  const hostSecret = seedMgr.getOrIssuePlayerSecret('NET-SHARD', 'u_host');
  const wolfSecret = seedMgr.getOrIssuePlayerSecret('NET-SHARD', 'u_wolf');
  assert.equal(
    seedMgr.startMatch('NET-SHARD', 'u_host', {
      now,
      customRoles: { u_host: 'villager', u_wolf: 'werewolf', u_seer: 'seer', u_vil: 'villager' },
    }).ok,
    true
  );
  await store.setJSON('rooms/NET-SHARD/state', seedMgr.exportSnapshot('NET-SHARD'));

  // Pick without confirming -> writes night shard
  assert.equal(
    (
      await router.handleRequest(
        req('/api/rooms/NET-SHARD/action', {
          headers: { 'x-room-player-secret': wolfSecret },
          body: { userId: 'u_wolf', action: 'night_action', actionType: 'wolf_bite', targetId: 'u_vil' },
        }),
        { now: now + 100 }
      )
    ).status,
    200
  );

  const savedBeforePoll = await store.getJSON<{ room: { version: number } }>('rooms/NET-SHARD/state');

  const poll1 = await (
    await router.handleRequest(
      req('/api/rooms/NET-SHARD/state?userId=u_host&sinceVersion=0&lang=vi', {
        headers: { 'x-room-player-secret': hostSecret },
      }),
      { now: now + 200 }
    )
  ).json();
  assert.equal(poll1.unchanged, false);
  const v1 = poll1.room.version as number;

  const poll2 = await (
    await router.handleRequest(
      req(`/api/rooms/NET-SHARD/state?userId=u_host&sinceVersion=${v1}&lang=vi`, {
        headers: { 'x-room-player-secret': hostSecret },
      }),
      { now: now + 300 }
    )
  ).json();
  assert.equal(poll2.unchanged, true);
  const savedAfter = await store.getJSON<{ room: { version: number } }>('rooms/NET-SHARD/state');
  assert.equal(savedAfter?.room.version, savedBeforePoll?.room.version);
});

test('Public/social privacy: /api/rooms hides in_match, friend requests hide logins, friends see lobby roomCode, strangers do not see in_match roomCode', async () => {
  resetNetlifyApiTestStore();
  const reg = async (username: string) => {
    const r = await (
      await netlifyApiHandler(
        req('/api/accounts/register', { body: { username, password: 'password123', displayName: `Dn${username.length}`, avatar: '🐺', region: 'VN' } })
      )
    ).json();
    return { id: r.account.id as string, auth: { authorization: `Bearer ${r.token}` } };
  };
  const a = await reg('login_alice');
  const b = await reg('login_bob');
  const c = await reg('login_carol');

  // Friend request: neither the response nor either overview may carry login handles.
  const fr = await (
    await netlifyApiHandler(
      req('/api/social/friends/request', {
        headers: a.auth,
        body: { userId: a.id, sender: { userId: a.id, displayName: 'Dn11', avatar: '🐺', username: 'login_alice' }, targetUserId: b.id },
      })
    )
  ).json();
  assert.equal(fr.ok, true);
  assert.equal(fr.status, 'pending');
  const overview = async (u: { id: string; auth: Record<string, string> }) =>
    (await (await netlifyApiHandler(req(`/api/social/overview?userId=${u.id}`, { headers: u.auth }))).json()) as {
      friends: { roomCode?: string }[];
      incomingRequests: { id: string }[];
      outgoingRequests: unknown[];
    };
  const bobPending = await overview(b);
  const alicePending = await overview(a);
  assert.equal(bobPending.incomingRequests.length, 1);
  assert.equal(alicePending.outgoingRequests.length, 1);
  for (const blob of [fr, bobPending, alicePending]) {
    assert.doesNotMatch(JSON.stringify(blob), /login_alice|login_bob|Username/);
  }

  // Accept, then bob waits in an Online lobby: friend alice sees the roomCode, stranger carol does not (private in_match).
  const acc = await netlifyApiHandler(
    req('/api/social/friends/respond', { headers: b.auth, body: { userId: b.id, requestId: bobPending.incomingRequests[0].id, decision: 'accept' } })
  );
  assert.equal(acc.status, 200);
  assert.doesNotMatch(JSON.stringify(await acc.json()), /"(sender|receiver)Username"/);

  const join = (code: string, id: string) =>
    netlifyApiHandler(req(`/api/rooms/${code}/join`, { body: { user: { id, name: id, avatar: '🐺', elo: 1500 }, villageSize: 6 } }));
  const hb = (user: { id: string; auth: Record<string, string> }, status: string, roomCode: string) =>
    netlifyApiHandler(
      req('/api/presence/heartbeat', { headers: user.auth, body: { userId: user.id, displayName: 'X', avatar: '🐺', status, roomCode } })
    );
  const hostSecret = (await (await join('PRV-WAIT', 'u_wait_host')).json()).playerSecret as string;
  assert.ok(hostSecret);
  await hb(b, 'in_lobby', 'PRV-WAIT');
  assert.equal((await overview(a)).friends[0].roomCode, 'PRV-WAIT');

  // Running match: hidden from /api/rooms and from the anonymous /api/presence.
  const j = await (await join('PRV-PLAY', 'u_play_host')).json();
  await netlifyApiHandler(
    req('/api/rooms/PRV-PLAY/action', { headers: { 'x-room-player-secret': j.playerSecret }, body: { userId: 'u_play_host', action: 'fill_bots' } })
  );
  const st = await netlifyApiHandler(
    req('/api/rooms/PRV-PLAY/action', { headers: { 'x-room-player-secret': j.playerSecret }, body: { userId: 'u_play_host', action: 'start' } })
  );
  assert.equal((await st.json()).room.status, 'in_match');
  const codes = ((await (await netlifyApiHandler(req('/api/rooms'))).json()).rooms as { code: string }[]).map((r) => r.code);
  assert.ok(codes.includes('PRV-WAIT'), 'waiting lobby stays listed');
  assert.ok(!codes.includes('PRV-PLAY'), 'in_match room must not be listed');

  await hb(c, 'in_match', 'PRV-PLAY');
  const pres = await (await netlifyApiHandler(req('/api/presence'))).json();
  const carol = (pres.online as { userId: string; roomCode?: string }[]).find((p) => p.userId === c.id);
  assert.ok(carol);
  assert.equal(carol.roomCode, undefined);
  assert.doesNotMatch(JSON.stringify(pres), /login_|"username"/);
});

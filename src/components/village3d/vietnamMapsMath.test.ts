import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAU_VANG_BRIDGE,
  HA_LONG_ANCHORED_CRUISES,
  HA_LONG_JUNK_ROUTES,
  HA_LONG_PIER_Y,
  HA_LONG_WATER_Y,
  HOI_AN_CANAL,
  SON_DOONG_STEPPING_STONES,
  buildCauVangObstacles,
  buildHoiAnObstacles,
  buildHaLongObstacles,
  buildSonDoongObstacles,
  getBiomeMaxWalkRadius,
  getCauVangBridgePoint,
  getSonDoongStreamZ,
  queryCauVangBridgeSurface,
  queryHaLongPierSurface,
  queryHoiAnBridgeSurface,
  sampleCauVangWalkHeight,
  sampleHaLongBaseTerrain,
  sampleHaLongWalkHeight,
  sampleHoiAnWalkHeight,
  sampleSonDoongTerrain,
  sampleVietnameseWalkHeight,
  sampleWaterSurfaceY,
} from './vietnamMapsMath';
import {
  resolveObstacles3D,
  resolveObstaclesCollision,
  stepCharacterVerticalPhysics,
} from '../../game/fpvCamera';
import type { AgrouMapBiome } from '../../game/agrouMechanics';

const VN_BIOMES = ['cau_vang', 'ha_long', 'son_doong', 'hoi_an'] as const;
const ALL_BIOMES: readonly AgrouMapBiome[] = [
  'forest',
  'frostpeak',
  'autumn',
  'cau_vang',
  'ha_long',
  'son_doong',
  'hoi_an',
];

test('All 7 maps have expanded walkable exploration radius (>= 35m)', () => {
  for (const biome of ALL_BIOMES) {
    const maxR = getBiomeMaxWalkRadius(biome);
    assert.ok(maxR >= 35.0, `${biome}: expected expanded walk radius >= 35m, got ${maxR}`);
  }
});

test('All four Vietnamese maps keep central campfire gathering clearing flat and obstacle-free', () => {
  const obstacleMap = {
    cau_vang: buildCauVangObstacles(),
    ha_long: buildHaLongObstacles(),
    son_doong: buildSonDoongObstacles(),
    hoi_an: buildHoiAnObstacles(),
  };

  for (const biome of VN_BIOMES) {
    const obstacles = obstacleMap[biome];
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      for (const r of [5.5, 9.2]) {
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        const y = sampleVietnameseWalkHeight(x, z, biome);
        assert.ok(
          Math.abs(y) < 0.05,
          `${biome}: expected flat campfire clearing at (${x.toFixed(1)}, ${z.toFixed(1)}), got y=${y}`
        );
        const resolved = resolveObstaclesCollision(x, z, 0.36, obstacles);
        const shift = Math.hypot(resolved.x - x, resolved.z - z);
        assert.ok(
          shift < 0.01,
          `${biome}: clearing point (${x.toFixed(1)}, ${z.toFixed(1)}) was pushed by obstacle (${shift.toFixed(2)}m)`
        );
      }
    }
  }
});

test('3D Obstacles: solid props block walking at ground level, allow jumping OVER and standing ON TOP', () => {
  const obstacles = [
    { kind: 'circle' as const, x: 5, z: 0, r: 1.0, baseY: 0, topY: 0.9 },
    { kind: 'obb' as const, x: -5, z: 0, hx: 1.2, hz: 0.4, rotY: 0, baseY: 0, topY: 0.45 },
    { kind: 'obb' as const, x: 0, z: -8, hx: 2.0, hz: 0.5, rotY: 0, baseY: 0, topY: 8.0 },
  ];

  // Walking straight into low boulder (feetY = 0 < 0.9 - 0.44) must block & push out!
  const blocked = resolveObstacles3D({
    x: 4.5,
    z: 0,
    feetY: 0,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(blocked.collided, true);
  assert.ok(blocked.x <= 3.65, `Expected push outside boulder radius, got x=${blocked.x}`);
  assert.equal(blocked.supportY, null);

  // Jumping over/onto the same boulder (feetY = 1.0 >= 0.9 - 0.44) passes cleanly and provides supportY = 0.9!
  const onTop = resolveObstacles3D({
    x: 5.0,
    z: 0,
    feetY: 1.0,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(onTop.collided, false);
  assert.equal(onTop.x, 5.0);
  assert.equal(onTop.supportY, 0.9);

  // Tall wall (topY = 8.0) blocks even when jumping at feetY = 1.3m
  const hitWall = resolveObstacles3D({
    x: 0,
    z: -7.5,
    feetY: 1.3,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(hitWall.collided, true);
  assert.ok(hitWall.z > -7.2);
});

test('Deep-water swimming physics: buoyant floating, Space climb-out impulse, and ledge fall gravity', () => {
  // 1. Plunging into Ha Long Bay deep water (waterY = -0.68, seabed = -2.55 -> depth = 1.87m)
  let state = stepCharacterVerticalPhysics({
    yOffset: 0,
    worldY: -1.8,
    supportY: -2.55,
    waterSurfaceY: HA_LONG_WATER_Y,
    vy: -2.0,
    isGrounded: false,
    crouchBlend: 0,
    jumpRequested: false,
    isCrouching: false,
    canJump: true,
    dt: 0.05,
  });
  assert.equal(state.isSwimming, true, 'Deep bay water should trigger swimming');
  assert.equal(state.splashedThisFrame, true, 'First entry into deep water should trigger splash');

  // Simulate 1.2s of floating without input -> character floats buoyantly near waterSurfaceY - 1.06
  for (let k = 0; k < 24; k++) {
    state = stepCharacterVerticalPhysics({
      yOffset: state.yOffset,
      worldY: state.worldY,
      supportY: -2.55,
      waterSurfaceY: HA_LONG_WATER_Y,
      vy: state.vy,
      isGrounded: state.isGrounded,
      wasSwimming: state.isSwimming,
      crouchBlend: state.crouchBlend,
      jumpRequested: false,
      isCrouching: false,
      canJump: true,
      dt: 0.05,
    });
  }
  const targetFloatY = HA_LONG_WATER_Y - 1.06;
  assert.ok(
    Math.abs(state.worldY - targetFloatY) < 0.18,
    `Expected buoyant float near ${targetFloatY.toFixed(2)}, got ${state.worldY.toFixed(2)}`
  );

  // 2. Pressing Space while swimming gives strong upward climb-out velocity
  const kick = stepCharacterVerticalPhysics({
    yOffset: state.yOffset,
    worldY: state.worldY,
    supportY: -2.55,
    waterSurfaceY: HA_LONG_WATER_Y,
    vy: state.vy,
    isGrounded: false,
    wasSwimming: true,
    crouchBlend: 0,
    jumpRequested: true,
    swimUpInput: true,
    isCrouching: false,
    canJump: true,
    dt: 0.05,
  });
  assert.ok(kick.vy > 4.5, `Expected strong swim-up/vault kick, got vy=${kick.vy}`);

  // 3. Stepping off an elevated obstacle (worldY = 1.0, supportY drops to 0.0) detaches and falls smoothly under gravity
  const ledgeStep = stepCharacterVerticalPhysics({
    yOffset: 0,
    worldY: 1.0,
    supportY: 0.0,
    waterSurfaceY: null,
    vy: 0,
    isGrounded: true,
    crouchBlend: 0,
    jumpRequested: false,
    isCrouching: false,
    canJump: true,
    dt: 0.05,
  });
  assert.equal(ledgeStep.isGrounded, false, 'Walking off a 1m ledge must detach and fall');
  assert.ok(ledgeStep.worldY > 0.85 && ledgeStep.worldY < 1.0, 'Should fall smoothly, not teleport instantaneously');
});

test('Cầu Vàng: monumental curved golden bridge is continuously walkable with solid railings and jumpable planters', () => {
  const obstacles = buildCauVangObstacles();
  let prevY = 0;
  let maxSlope = 0;

  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const pt = getCauVangBridgePoint(t);
    const surf = queryCauVangBridgeSurface(pt.x, pt.z);
    assert.equal(surf.onBridge, true, `Expected bridge surface at t=${t}`);
    const walkY = sampleCauVangWalkHeight(pt.x, pt.z);
    assert.ok(Math.abs(walkY - pt.y) < 0.02);

    const res = resolveObstacles3D({
      x: pt.x,
      z: pt.z,
      feetY: walkY,
      playerRadius: 0.36,
      obstacles,
    });
    const shift = Math.hypot(res.x - pt.x, res.z - pt.z);
    assert.ok(shift < 0.05, `Bridge centerline blocked at t=${t.toFixed(2)} (shift=${shift.toFixed(2)})`);

    if (i > 0) {
      const prevPt = getCauVangBridgePoint((i - 1) / 32);
      const stepDist = Math.hypot(pt.x - prevPt.x, pt.z - prevPt.z);
      const slope = Math.abs(walkY - prevY) / Math.max(0.01, stepDist);
      maxSlope = Math.max(maxSlope, slope);
    }
    prevY = walkY;
  }

  const apex = getCauVangBridgePoint(0.5);
  assert.ok(apex.y > 2.5, `Expected grand bridge apex > 2.5m, got ${apex.y}`);
  assert.ok(maxSlope < 0.35, `Expected gentle walkable bridge slope < 0.35, got ${maxSlope}`);

  // Outer bridge railing at apex must push player back even while jumping
  const outsideRailZ = CAU_VANG_BRIDGE.centerZ - (CAU_VANG_BRIDGE.radius + CAU_VANG_BRIDGE.halfWidth + 0.25);
  const blocked = resolveObstacles3D({
    x: 0,
    z: outsideRailZ,
    feetY: apex.y + 0.5,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(blocked.collided, true);
});

test('Vịnh Hạ Long: walkable piers, open swimmable emerald bay, and solid karsts/floating houses', () => {
  const obstacles = buildHaLongObstacles();

  const poiWaypoints: Array<[string, number, number]> = [
    ['West Pier', -13.0, -12.0],
    ['North Cross-Dock', 0.0, -17.6],
    ['East Pier', 13.0, -12.0],
    ['Pearl Farm Dock', 21.0, -17.5],
    ['SE Limestone Lookout', 18.0, 8.2],
    ['SW Sandy Cove', -15.2, 10.2],
  ];

  for (const [label, x, z] of poiWaypoints) {
    const y = sampleHaLongWalkHeight(x, z);
    assert.ok(y >= -0.05, `${label} should be dry & above water, got y=${y}`);
    const res = resolveObstacles3D({ x, z, feetY: y, playerRadius: 0.36, obstacles });
    const shift = Math.hypot(res.x - x, res.z - z);
    assert.ok(shift < 0.05, `${label} waypoint (${x},${z}) blocked (shift=${shift.toFixed(2)})`);
  }

  // Open bay water between piers & karsts must be freely enterable & deep enough to swim!
  const waterY = sampleWaterSurfaceY(0, -25.0, 'ha_long');
  const bedY = sampleHaLongBaseTerrain(0, -25.0);
  assert.equal(waterY, HA_LONG_WATER_Y);
  assert.ok(waterY! - bedY > 1.5, 'Ha Long Bay water should be deep enough to swim');

  // Floating house must solidly block swimming/walking through it
  const hitHouse = resolveObstacles3D({
    x: -7.5,
    z: -22.2,
    feetY: -1.5,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(hitHouse.collided, true);

  // Moving wooden junks must NEVER sail through each other, anchored white cruises, or karsts/islands!
  const solidIslands: Array<[string, number, number, number]> = [
    ['Hòn Trống', -5.5, -34.5, 4.5],
    ['Hòn Mái', 1.2, -34.5, 4.5],
    ['NE Inner Karst', 27.5, -30.5, 6.2],
    ['West Inner Karst', -32.0, -8.0, 6.0],
    ['East Inner Karst', 33.5, 4.5, 6.0],
    ['Đảo Ti Tốp Peak', -28.0, 34.0, 14.0],
    ['South Sandbar', 0.0, 28.0, 7.5],
  ];
  for (let t = 0; t <= 360; t += 2) {
    const positions = HA_LONG_JUNK_ROUTES.map((r) => {
      const a = r.phase + t * r.speed;
      return { x: r.cx + Math.cos(a) * r.rx, z: r.cz + Math.sin(a) * r.rz };
    });
    for (let i = 0; i < positions.length; i++) {
      // Junk vs Junk clearance (>= 18m)
      for (let j = i + 1; j < positions.length; j++) {
        const d = Math.hypot(positions[i].x - positions[j].x, positions[i].z - positions[j].z);
        assert.ok(d >= 18.0, `Junk #${i} and #${j} collided at t=${t}s (dist=${d.toFixed(1)}m)`);
      }
      // Junk vs Anchored White Cruise clearance (>= 14m)
      for (let c = 0; c < HA_LONG_ANCHORED_CRUISES.length; c++) {
        const cr = HA_LONG_ANCHORED_CRUISES[c];
        const d = Math.hypot(positions[i].x - cr.x, positions[i].z - cr.z);
        assert.ok(d >= 14.0, `Junk #${i} clipped Cruise #${c} at t=${t}s (dist=${d.toFixed(1)}m)`);
      }
      // Junk vs Karsts / Islands clearance
      for (const [label, kx, kz, kr] of solidIslands) {
        const d = Math.hypot(positions[i].x - kx, positions[i].z - kz);
        assert.ok(d >= kr + 5.5, `Junk #${i} rammed ${label} at t=${t}s (dist=${d.toFixed(1)}m)`);
      }
    }
  }
});

test('Hang Sơn Đoòng: colossal 35m cavern with stepping stones, swimmable underground river & sunlit jungle mound', () => {
  const obstacles = buildSonDoongObstacles();

  for (const stone of SON_DOONG_STEPPING_STONES) {
    const y = sampleSonDoongTerrain(stone.x, stone.z);
    assert.ok(y >= 0.0, `Stepping stone at (${stone.x},${stone.z}) should be dry, got y=${y}`);
    const res = resolveObstacles3D({ x: stone.x, z: stone.z, feetY: y, playerRadius: 0.36, obstacles });
    assert.ok(Math.hypot(res.x - stone.x, res.z - stone.z) < 0.05);
  }

  // Deep turquoise underground river away from stones is swimmable!
  const midStreamZ = getSonDoongStreamZ(0);
  const streamBedY = sampleSonDoongTerrain(0, midStreamZ);
  const streamWaterY = sampleWaterSurfaceY(0, midStreamZ, 'son_doong');
  assert.ok(streamWaterY !== null);
  assert.ok(streamWaterY! - streamBedY >= 1.0, `Expected swimmable underground river depth >= 1.0m, got ${streamWaterY! - streamBedY}`);

  // Expanded cave wall at r = 35m stops player cleanly
  const wallRes = resolveObstacles3D({ x: 34.4, z: 0, feetY: 0, playerRadius: 0.36, obstacles });
  assert.equal(wallRes.collided, true);
  assert.ok(wallRes.x < 33.8);
});

test('Phố Cổ Hội An: Chùa Cầu, East Bridge, jumpable low canal curbs & swimmable Hoài River', () => {
  const obstacles = buildHoiAnObstacles();

  // Walk cleanly through Chùa Cầu (x = 0, z = -12.2 -> -23.0)
  for (let z = -12.2; z >= -23.0; z -= 1.2) {
    const bridge = queryHoiAnBridgeSurface(0, z);
    assert.equal(bridge.onBridge, true);
    assert.equal(bridge.isChuaCau, true);
    const y = sampleHoiAnWalkHeight(0, z);
    assert.ok(y >= 0);
    const res = resolveObstacles3D({ x: 0, z, feetY: y, playerRadius: 0.36, obstacles });
    assert.ok(Math.hypot(res.x, res.z - z) < 0.05, `Chùa Cầu blocked at z=${z}`);
  }

  // East wooden footbridge at x = 18.0
  const eastBridgeMid = sampleHoiAnWalkHeight(18.0, HOI_AN_CANAL.centerZ);
  assert.ok(eastBridgeMid > 0.85);

  // Hoài River canal is deep enough to swim!
  const canalWaterY = sampleWaterSurfaceY(-8.0, HOI_AN_CANAL.centerZ, 'hoi_an');
  const canalBedY = sampleHoiAnWalkHeight(-8.0, HOI_AN_CANAL.centerZ);
  assert.equal(canalWaterY, HOI_AN_CANAL.waterY);
  assert.ok(canalWaterY! - canalBedY >= 1.1, 'Hoài River should be deep enough to swim');

  // Canal stone curb is low (0.44m) so you can step/jump over it into the Hoài River!
  const jumpOverCurb = resolveObstacles3D({
    x: -5.0,
    z: -13.8,
    feetY: 0.55,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(jumpOverCurb.collided, false, 'Jumping over low canal curb should let player dive into Hoài River');

  // Carved stone boat-landing steps at x = ±8.5 are low (0.08m) so swimmers step out onto either bank easily
  for (const bx of [-8.5, 8.5]) {
    for (const bz of [-13.8, -21.4]) {
      const stepOut = resolveObstacles3D({ x: bx, z: bz, feetY: 0.12, playerRadius: 0.36, obstacles });
      assert.equal(stepOut.collided, false, `Expected boat-landing step at (${bx},${bz}) to allow step-out`);
    }
  }
});

test('Cầu Vàng: E/W cliff flank barriers, Giant Stone Hands, Ga Marseille & anti-underside-teleport', () => {
  const obstacles = buildCauVangObstacles();

  // E/W outer flank cliff barriers stop players from slipping off the cliff between r=34.5 ring and bridge entrance
  const westFlank = resolveObstacles3D({ x: -28.2, z: -4.6, feetY: 0, playerRadius: 0.36, obstacles });
  assert.equal(westFlank.collided, true, 'West cliff flank barrier must block cliff fall');
  const eastFlank = resolveObstacles3D({ x: 28.2, z: -4.6, feetY: 0, playerRadius: 0.36, obstacles });
  assert.equal(eastFlank.collided, true, 'East cliff flank barrier must block cliff fall');

  // Ga Marseille station hall & podium is solid
  const stationHit = resolveObstacles3D({ x: -15.5, z: 36.5, feetY: 0, playerRadius: 0.36, obstacles });
  assert.equal(stationHit.collided, true, 'Ga Marseille station must have solid collider');

  // Giant Stone Hands: under-deck palm blocks players underneath the bridge, while deck centerline stays clear
  const handPt = getCauVangBridgePoint(0.37);
  const underPalmHit = resolveObstacles3D({
    x: handPt.x,
    z: handPt.z,
    feetY: handPt.y - 3.0,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(underPalmHit.collided, true, 'Giant Stone Hand palm must be solid below deck');
  const onDeckClear = resolveObstacles3D({
    x: handPt.x,
    z: handPt.z,
    feetY: handPt.y,
    playerRadius: 0.36,
    obstacles,
  });
  assert.equal(onDeckClear.collided, false, 'Giant Stone Hand must not block walking on bridge deck');

  // Anti-underside-teleport: player below bridge in gorge (y = -10) must NOT snap up to deckY
  const belowY = sampleCauVangWalkHeight(handPt.x, handPt.z, -10.0);
  assert.ok(belowY < handPt.y - 4.0, `Expected base terrain below bridge, got ${belowY} vs deck ${handPt.y}`);
  const onBridgeY = sampleCauVangWalkHeight(handPt.x, handPt.z, handPt.y);
  assert.ok(Math.abs(onBridgeY - handPt.y) < 0.01, 'Player on bridge deck should stay on deck');

  // Hạ Long Đảo Ti Tốp island has a solid collider matching visual mesh
  const haLongObs = buildHaLongObstacles();
  const tiTopHit = resolveObstacles3D({ x: -28.0, z: 34.0, feetY: 0, playerRadius: 0.36, obstacles: haLongObs });
  assert.equal(tiTopHit.collided, true, 'Đảo Ti Tốp must have solid collider');
});

test('Live QA regressions: Sơn Đoòng stalagmites, Hội An sampans + under-bridge swim + Lai Viễn Kiều SW corner', () => {
  // 1. Sơn Đoòng Wedding Cake & Hand of Dog enlarged bases + Garden of Edam trees block clipping behind sinkhole mound
  const sdObs = buildSonDoongObstacles();
  const weddingCakeHit = resolveObstacles3D({ x: 8.8 + 3.0, z: -26.5, feetY: 1.5, playerRadius: 0.36, obstacles: sdObs });
  assert.equal(weddingCakeHit.collided, true, 'Wedding Cake outer travertine tier must block player');
  const handOfDogHit = resolveObstacles3D({ x: -16.5 + 3.1, z: -18.2, feetY: 0.5, playerRadius: 0.36, obstacles: sdObs });
  assert.equal(handOfDogHit.collided, true, 'Hand of Dog wide base must block player');

  // 2. Hội An sampans block swimmers (feetY = -1.6) and keep TPV camera out of canopy (topY >= 1.35)
  const haObs = buildHoiAnObstacles();
  for (const [bx, bz] of [
    [-10.2, -16.6],
    [-19.5, -18.5],
    [8.8, -17.2],
    [25.2, -18.0],
  ] as const) {
    const boatHit = resolveObstacles3D({ x: bx, z: bz, feetY: -1.6, playerRadius: 0.36, obstacles: haObs });
    assert.equal(boatHit.collided, true, `Sampan at (${bx},${bz}) must block swimmers`);
  }

  // 3. Swimming straight through Chùa Cầu's centre arch (x = -4 -> +4) is NOT blocked by overhead bridge side railings,
  //    while walkers on the deck (feetY = 1.48) STILL collide against the railings!
  for (let x = -4.0; x <= 4.0; x += 0.5) {
    const swimRes = resolveObstacles3D({
      x,
      z: HOI_AN_CANAL.centerZ,
      feetY: -1.6,
      playerRadius: 0.36,
      obstacles: haObs,
    });
    assert.equal(swimRes.collided, false, `Swimmer under Chùa Cầu arch should not hit railing at x=${x}`);
  }
  const deckRailHit = resolveObstacles3D({
    x: -2.4,
    z: HOI_AN_CANAL.centerZ,
    feetY: 1.48,
    playerRadius: 0.36,
    obstacles: haObs,
  });
  assert.equal(deckRailHit.collided, true, 'Walker on Chùa Cầu deck must still collide with bridge side wall');

  const underBridgeY = sampleHoiAnWalkHeight(0, HOI_AN_CANAL.centerZ, -1.55);
  assert.ok(
    underBridgeY < -1.0,
    `Swimmer under Chùa Cầu should sample riverbed (< -1.0), got ${underBridgeY}`
  );
  const onBridgeY = sampleHoiAnWalkHeight(0, HOI_AN_CANAL.centerZ, 1.48);
  assert.ok(onBridgeY > 1.3, `Walker on Chùa Cầu deck should stay on deck, got ${onBridgeY}`);

  // 3b. Hạ Long floating-house gangplank aprons bridge all 4 pier-to-house gaps at walkable pier height
  for (const [ax, az] of [
    [-7.5, -19.8],
    [7.2, -19.8],
    [-16.0, -12.8],
    [22.8, -19.5],
  ] as const) {
    const apronY = sampleHaLongWalkHeight(ax, az);
    assert.ok(
      apronY >= HA_LONG_PIER_Y - 0.05,
      `Expected walkable gangplank apron at Hạ Long (${ax},${az}), got y=${apronY}`
    );
  }

  // 4. Lai Viễn Kiều SW corner between red pillar (-2.55, -12.4) & Guardian Dog pedestal (-4.25, -11.6) is cleanly passable
  let px = -3.35;
  let pz = -12.6;
  for (let step = 0; step < 12; step++) {
    const res = resolveObstacles3D({ x: px, z: pz + 0.18, feetY: 0, playerRadius: 0.36, obstacles: haObs });
    px = res.x;
    pz = res.z;
  }
  assert.ok(
    pz > -10.8,
    `Player must slide cleanly out of Lai Viễn Kiều SW corner without getting trapped, got (${px.toFixed(2)}, ${pz.toFixed(2)})`
  );
});

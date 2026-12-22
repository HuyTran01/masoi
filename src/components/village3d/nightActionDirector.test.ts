import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { NightSkillCutsceneEvent, Player } from '../../types/game';
import { AgrouSeatVisual } from './buildAgrouAdventurer';
import { createNightActionDirector } from './nightActionDirector';

// A seat whose unknown body parts are plain groups: enough for the director to pose it.
const seat = () =>
  new Proxy({ homePos: new THREE.Vector3(3, 0, 0), currentPos: new THREE.Vector3(), walkPhase: 0, haloMat: new THREE.MeshBasicMaterial(), eyeLeftMat: new THREE.MeshBasicMaterial(), eyeRightMat: new THREE.MeshBasicMaterial() } as any, {
    get: (t, k) => (k in t ? t[k] : (t[k] = new THREE.Group())),
  }) as AgrouSeatVisual;

const scene = (id: string) =>
  ({ id, kind: 'werewolf', actorIds: ['a'], primaryTargetId: 'b' }) as unknown as NightSkillCutsceneEvent;

/** Frames 400 ms apart, as on a hitching machine: the 3D step is capped, so scene time crawls. */
function rig() {
  const director = createNightActionDirector(new THREE.Scene());
  const seats = [seat(), seat()];
  const played: string[] = [];
  let now = 1000;
  const frame = (sceneEvent: NightSkillCutsceneEvent | null, cancelled = false) => {
    director.update({
      sceneEvent,
      cancelled,
      now,
      seats,
      activePlayers: [{ id: 'a' }, { id: 'b' }] as Player[],
      biomeKey: 'san_dinh',
      dt: 0.05,
      simDt: 0.05,
      elapsed: now / 1000,
      onPlaySfx: (kind) => played.push(kind),
    });
    now += 400;
  };
  return { frame, played };
}

test('the skill sound follows wall time through long frames, once', () => {
  const { frame, played } = rig();
  const s = scene('s1');
  frame(s);
  frame(s);
  assert.equal(played.length, 0, '400 ms in');
  frame(s);
  assert.equal(played.length, 1, '800 ms in');
  frame(s);
  frame(null);
  frame(null);
  assert.equal(played.length, 1);
});

test('a scene that ends or is replaced before the cue plays it then, once', () => {
  const { frame, played } = rig();
  frame(scene('s1'));
  frame(null);
  assert.equal(played.length, 1, 'ended');
  frame(scene('s2'));
  frame(scene('s3'));
  assert.equal(played.length, 2, 'replaced');
  frame(null);
  frame(null);
  assert.equal(played.length, 3);
});

test('a cancelled scene (phase change, leaving, hidden) stays silent', () => {
  const { frame, played } = rig();
  const s = scene('s1');
  frame(s);
  frame(s, true);
  frame(null, true);
  frame(null);
  assert.equal(played.length, 0);
  frame(scene('s2'));
  frame(null, true); // the queue was cleared by the phase change itself
  assert.equal(played.length, 0);
});

import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCameraRig } from './cameraRig';
import { sound, type SpatialAudioFrame } from '../../../utils/sound';

// A sleeper and the player whose turn it is sit side by side: if their ears differ, the fire is quieter on one.
const sent: SpatialAudioFrame[] = [];
mock.method(sound, 'updateSpatialFrame', (f: SpatialAudioFrame) => void sent.push(f));

const home = new THREE.Vector3(4, 0, 4);
type Opts = { awake: boolean; preset?: string; roaming?: boolean; alive?: boolean; phases?: string[] };

/** One machine through the given phases, 2 s each: what its ear was told, tick by tick. */
function run({ awake, preset = 'campfire', roaming = false, alive = true, phases = ['day_discussion', 'night'] }: Opts) {
  sent.length = 0;
  const camera = new THREE.PerspectiveCamera();
  const rig = createCameraRig(camera, {} as any);
  const seat = { homePos: home, worldPos: new THREE.Vector3(3, 1.4, 3), ghostPos: new THREE.Vector3(9, 2, 1) };
  let now = 1000;
  for (const phase of phases) {
    const blind = phase === 'night' && alive && !awake;
    const direct = preset === 'first_person' || preset === 'third_person';
    // where the camera really is: the sleeping spot, or out on the orbit / behind the puppet's eyes
    if (blind) camera.position.set(home.x, 1.62, home.z);
    else if (direct) camera.position.set(3, 1.5, 3);
    else camera.position.set(0, preset === 'overhead' ? 15 : 5, preset === 'overhead' ? 3 : 15);
    camera.lookAt(blind ? new THREE.Vector3(0, 0.58, 0) : new THREE.Vector3(2, 1, -3));
    camera.updateMatrixWorld();
    for (let i = 0; i < 20; i++, now += 100) {
      rig.syncAudioListener({
        st: { phase, isTitleScreen: false, isUserRoaming: roaming }, me: { isAlive: alive }, activeBiomeKey: 'san_dinh',
        isDay: phase !== 'night', isNightBlindfolded: blind, isDirectLook: direct, isUserGhost: !alive, mySeatNow: seat,
      } as any, now);
    }
  }
  return sent.map(({ x, y, z, fx, fy, fz, ux, uy, uz }) => [x, y, z, fx, fy, fz, ux, uy, uz]);
}

const VIEWS = ['campfire', 'overhead', 'first_person', 'third_person'];
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the ear at night', () => {
  sound.setNight(true); // an Online night; the rig itself only trusts it in the night phase
  for (const preset of VIEWS) {
    for (const roaming of [false, true]) {
      it(`is the same asleep and awake: ${preset}${roaming ? ', up and walking' : ''}`, () => {
        const phases = ['day_discussion', 'night', 'day_discussion'];
        assert.deepEqual(run({ awake: true, preset, roaming, phases }), run({ awake: false, preset, roaming, phases }));
      });
    }

    it(`glides between day and night, never jumps: ${preset}`, () => {
      const ears = run({ awake: true, preset, phases: ['day_discussion', 'night', 'day_discussion'] });
      for (let i = 1; i < ears.length; i++) assert.ok(dist(ears[i - 1], ears[i]) < 2.5, `tick ${i}: ${dist(ears[i - 1], ears[i])} m`);
    });
  }

  it('stays with the camera against the bots', () => {
    sound.setNight(true, { solo: true });
    assert.deepEqual(run({ awake: true, phases: ['night'] })[0].slice(0, 3), [0, 5, 15]);
    sound.setNight(true);
  });

  it('leaves day and ghosts where they were', () => {
    assert.deepEqual(run({ awake: true, phases: ['day_discussion'] })[0].slice(0, 3), [0, 5, 15]);
    assert.deepEqual(run({ awake: true, preset: 'first_person', phases: ['day_discussion'] })[0].slice(0, 3), [3, 1.4, 3]);
    assert.deepEqual(run({ awake: true, alive: false, phases: ['night'] })[0].slice(0, 3), [9, 3, 1]);
  });
});

// One regression per account/social hardening fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GMRoomManager } from './gmRooms.ts';

const open = (m: GMRoomManager, code: string, net?: string, status: 'setup' | 'in_match' = 'setup') =>
  m.syncFromHost(code, 'host', { status, playerCount: 4 }, undefined, net);

test('GM rooms: one network cannot push out another moderator, and a full table keeps running matches', () => {
  const m = new GMRoomManager();
  open(m, 'REAL-SETUP', '1.1.1.1');
  for (let i = 0; i < 600; i++) assert.equal(open(m, `SPAM-${i}`, '2.2.2.2').ok, true);
  assert.ok(m.getHostState('REAL-SETUP'), 'spam from one network only recycles its own rooms');
  assert.ok(m.listRooms().length <= 21);

  const full = new GMRoomManager();
  open(full, 'REAL-LIVE', '1.1.1.1', 'in_match');
  open(full, 'REAL-SEATED', '1.1.1.2');
  full.joinAsPlayer('REAL-SEATED', { id: 'phone', name: 'An' });
  for (let i = 0; i < 700; i++) open(full, `N-${i}`, `10.0.${i >> 8}.${i & 255}`);
  assert.ok(full.getHostState('REAL-LIVE'), 'a running match is never evicted');
  assert.ok(full.getHostState('REAL-SEATED'), 'empty rooms go before rooms with phones in them');

  const running = new GMRoomManager();
  for (let i = 0; i < 500; i++) open(running, `L-${i}`, `10.1.${i >> 8}.${i & 255}`, 'in_match');
  assert.equal(open(running, 'LATE', '3.3.3.3').ok, false);
  assert.ok(running.getHostState('L-0'));
});

test('GM rooms: the per-network count survives a restart', () => {
  const m = new GMRoomManager();
  for (let i = 0; i < 20; i++) open(m, `A-${i}`, '2.2.2.2', 'in_match');
  const restored = new GMRoomManager();
  restored.importAllSnapshots(m.exportAllSnapshots());
  assert.equal(open(restored, 'A-20', '2.2.2.2').ok, false);
});

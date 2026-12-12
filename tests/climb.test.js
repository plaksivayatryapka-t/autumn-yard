import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { Player } from '../src/player.js';
import { Colliders } from '../src/colliders.js';

function setup() {
  const col = new Colliders();
  col.tree([{ p: new Vector3(), r: 0.3 }, { p: new Vector3(0.35, 5, 0), r: 0.15 }]);
  const player = new Player({ root: new Group(), animate() {} }, col);
  player.place(new Vector3(0, 0, -1), 0);
  function move(key, frames, stick) {
    const input = { down: (...keys) => keys.includes(key), hit: k => k === key, stick };
    for (let i = 0; i < frames; i++) player.update(1 / 60, input, 0);
  }
  return { player, move, col };
}

test('walk up a leaning trunk, stop, circle, descend and walk away', () => {
  const { player, move } = setup();
  move('KeyW', 360);
  assert.ok(player.climb && player.pos.y > 4 && player.pos.y < 5);
  assert.ok(player.pos.x > 0.25);
  const held = player.pos.clone();
  move(null, 300);
  assert.ok(player.pos.equals(held));
  move('KeyD', 30);
  assert.equal(player.pos.y, held.y);
  assert.ok(player.pos.distanceTo(held) > 0.2);
  move('KeyS', 240);
  assert.ok(player.grounded && !player.climb);
  assert.equal(player.pos.y, 0);
  assert.ok(Math.abs(player.cat.root.rotation.x) < 1e-6);
});

test('touch joystick climbs, jump detaches and normal gravity lands', () => {
  const { player, move } = setup();
  move(null, 90, { x: 0, y: -1 });
  assert.ok(player.climb && player.pos.y > 1);
  move('Space', 1);
  assert.ok(!player.climb && player.vy > 0);
  move(null, 120);
  assert.ok(player.grounded && player.pos.z < -1);
});

test('grazing a tree or pressing into a bush never starts climbing', () => {
  const { player, move, col } = setup();
  player.place(new Vector3(0.47, 0, 0), 0);
  move('ArrowUp', 20);
  assert.equal(player.climb, null);
  col.cyl(2, 0, 0.4, 0, 2, 'bush');
  player.place(new Vector3(2, 0, -1), 0);
  move('ArrowUp', 100);
  assert.ok(player.grounded && !player.climb && player.pos.z < 0);
});

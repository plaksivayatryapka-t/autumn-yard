import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { Colliders } from '../src/colliders.js';
import { Player } from '../src/player.js';
import { KittenTrail } from '../src/kitten.js';

function setup() {
  const col = new Colliders();
  const kitten = { root: new Group(), animate(p, pose) { this.pose = pose; } };
  const mother = new Player({ root: new Group(), animate() {} }, col);
  mother.place(new Vector3(), 0);
  const trail = new KittenTrail(kitten, mother);
  function move(key, frames) {
    const input = { down: (...keys) => keys.includes(key), hit: k => k === key };
    for (let i = 0; i < frames; i++) {
      mother.update(1 / 60, input, 0);
      trail.update(1 / 60);
    }
  }
  const gap = () => mother.cat.root.position.distanceTo(kitten.root.position);
  return { mother, kitten, col, move, gap };
}

test('kitten follows by one metre, then sits without closing the gap', () => {
  const { gap, move, kitten } = setup();
  assert.equal(gap(), 1);
  move('KeyW', 100);
  assert.ok(Math.abs(gap() - 1) < 0.001);
  assert.ok(kitten.pose.speed > 1);
  move(null, 180);
  assert.ok(kitten.pose.sitting && Math.abs(gap() - 1) < 0.002);
});

test('kitten follows up a leaning tree, clings, circles and comes down', () => {
  const { col, move, kitten, gap, mother } = setup();
  col.tree([{ p: new Vector3(0, 0, 2), r: 0.3 }, { p: new Vector3(0.3, 6, 2), r: 0.18 }]);
  move('KeyW', 240);
  move(null, 180);
  assert.ok(kitten.pose.climbing && !kitten.pose.sitting);
  assert.ok(Math.abs(gap() - 1) < 0.001);
  assert.ok(kitten.root.position.y < mother.pos.y);
  move('KeyD', 110);
  assert.ok(kitten.pose.climbing && kitten.pose.speed > 0);
  move('KeyS', 125);
  assert.ok(kitten.pose.reverse && kitten.root.position.y > mother.pos.y);
  move('KeyS', 210);
  assert.ok(kitten.pose.grounded && !kitten.pose.climbing);
  assert.equal(kitten.root.position.y, 0);
});

test('jumping in place leaves the kitten one metre behind', () => {
  const { move, kitten, gap } = setup();
  move('Space', 1);
  move(null, 120);
  assert.ok(Math.abs(gap() - 1) < 0.001);
  assert.ok(kitten.pose.grounded);
  assert.equal(kitten.root.position.y, 0);
});

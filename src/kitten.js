import * as THREE from 'three';

const GAP = 1; // metres along the route, including vertical travel

// Replay the mother's path by distance so the kitten follows bends, jumps and
// the actual bark of a leaning tree without needing its own collision solver.
export class KittenTrail {
  constructor(kitten, player) {
    this.kitten = kitten;
    this.player = player;
    this.reset();
  }

  sample(distance) {
    const { cat, climb, grounded, vy } = this.player;
    return { distance, pos: cat.root.position.clone(), rotation: cat.root.quaternion.clone(),
      climbing: !!climb, grounded, vy };
  }

  reset() {
    const player = this.player;
    const start = this.sample(0);
    start.pos.x -= GAP * Math.sin(player.yaw);
    start.pos.z -= GAP * Math.cos(player.yaw);
    start.pos.y = player.col.groundAt(start.pos.x, start.pos.z, 0.1, player.pos.y + 0.22);
    this.path = [start, this.sample(GAP)];
    this.pose = start;
    this.cursor = this.idle = 0;
    this.kitten.root.position.copy(start.pos);
    this.kitten.root.quaternion.copy(start.rotation);
  }

  update(dt) {
    const { path, player, kitten } = this;
    const last = path.at(-1);
    const pos = player.cat.root.position;
    // A jump straight up doesn't move the trail forward.
    if (last.grounded && !player.grounded && !player.climb &&
        Math.hypot(pos.x - last.pos.x, pos.z - last.pos.z) < 0.001) return this.animate(dt, this.pose, 0, false);
    const distance = last.pos.distanceTo(pos);
    if (distance > 1.5) { this.reset(); return; } // repositioned outside normal movement
    if (distance > 0.001) path.push(this.sample(last.distance + distance));

    const end = path.at(-1).distance;
    const previous = this.cursor;
    this.cursor = Math.max(previous, end - GAP);
    // Finish a leap if the mother stops just after landing. Rebuild the gap
    // as she walks away instead of leaving the kitten suspended in the air.
    if (!path[0].grounded && !path[0].climbing && player.grounded && distance < 0.001) {
      this.cursor = Math.min(end, this.cursor + dt * Math.max(2, Math.abs(path[0].vy)));
    }
    while (path.length > 2 && path[1].distance <= this.cursor) path.shift();
    const [a, b] = path;
    const t = (this.cursor - a.distance) / (b.distance - a.distance);
    const pose = t < 0.5 ? a : b;
    const root = kitten.root;
    const reverse = b.pos.y < a.pos.y;
    root.position.lerpVectors(a.pos, b.pos, t);
    root.quaternion.slerpQuaternions(a.rotation, b.rotation, t);

    this.pose = pose;
    this.animate(dt, pose, (this.cursor - previous) / Math.max(dt, 0.0001), reverse);
  }

  animate(dt, pose, speed, reverse) {
    const { player, kitten } = this;
    this.idle = speed < 0.05 && pose.grounded ? this.idle + dt : 0;
    kitten.lookTarget = this.idle > 0.2 ? player.pos.clone().add(new THREE.Vector3(0, 0.25, 0)) : null;
    kitten.animate(dt, {
      speed: pose.grounded || pose.climbing ? speed : 0, grounded: pose.grounded || pose.climbing,
      vy: pose.vy, climbing: pose.climbing, reverse, sitting: this.idle > 1.2,
    });
  }
}

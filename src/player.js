import * as THREE from 'three';

export class Input {
  constructor(el) {
    this.keys = new Set();
    this.pressed = new Set();
    this.dx = 0; this.dy = 0; this.wheel = 0;
    this.locked = false; this.dragging = false;
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code); this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    el.addEventListener('mousedown', () => { this.dragging = true; });
    addEventListener('mouseup', () => { this.dragging = false; });
    addEventListener('mousemove', (e) => {
      if (this.locked || this.dragging) { this.dx += e.movementX; this.dy += e.movementY; }
    });
    el.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; });
  }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(code) { return this.pressed.has(code); }
  endFrame() { this.pressed.clear(); this.dx = 0; this.dy = 0; this.wheel = 0; }
}

const STEP = 0.22, RADIUS = 0.17, HEIGHT = 0.4, GRAV = 16, JUMP = 5.4;

export class Player {
  constructor(cat, col) {
    this.cat = cat;
    this.col = col;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.vy = 0; this.grounded = true;
    this.yaw = 0; this.speed = 0;
    this.idle = 0; this.napping = false; this.frozen = false;
    this.stepPhase = 0;
    this.events = [];
    this.climb = null;
    this.gripDelay = 0;
    this.tilt = 0;
  }

  place(p, yaw) {
    this.climb = null;
    this.tilt = this.gripDelay = this.speed = this.vy = 0;
    this.grounded = true;
    this.pos.copy(p);
    this.pos.y = this.col.groundAt(p.x, p.z, RADIUS, p.y + STEP);
    this.yaw = yaw;
    this.sync();
  }

  sync() {
    this.cat.root.position.copy(this.pos);
    const root = this.cat.root;
    root.rotation.set(-this.tilt, this.yaw, 0, 'YXZ');
    // The model origin is between the paws. Keep the body centre clear of the bark.
    const offset = Math.sin(this.tilt);
    root.position.y += 0.27 * offset;
    root.position.x += Math.sin(this.yaw) * RADIUS * offset;
    root.position.z += Math.cos(this.yaw) * RADIUS * offset;
  }

  tryGrip(ix, iz, dx, dz) {
    for (const tree of this.col.trees) {
      if (this.pos.y > tree.y1 - 0.6 ||
          Math.hypot(this.pos.x - tree.x, this.pos.z - tree.z) > tree.r + RADIUS + 0.025) continue;
      const bark = this.col.trunkAt(tree, this.pos.y + 0.2);
      const x = bark.x - this.pos.x, z = bark.z - this.pos.z;
      const d = Math.hypot(x, z);
      // Passing a tree tangentially should still feel like walking past it.
      if (d > bark.rad + RADIUS + 0.025 || dx * x + dz * z < d * 0.75) continue;
      const len = Math.hypot(ix, iz);
      this.climb = { tree, x: ix / len, z: iz / len, orbit: 0 };
      this.yaw = Math.atan2(x, z);
      this.grounded = false;
      this.idle = this.vy = this.speed = 0;
      this.vel.set(0, 0, 0);
      return;
    }
  }

  climbStep(dt, ix, iz, target, jump) {
    const { tree, x, z } = this.climb;
    // Keep the approach direction as "up", even if the camera turns.
    const scale = Math.min(1.9, target * 0.7) / (Math.hypot(ix, iz) || 1);
    const up = (ix * x + iz * z) * scale;
    const side = (ix * z - iz * x) * scale;
    const oldY = this.pos.y;
    this.pos.y = THREE.MathUtils.clamp(oldY + up * dt, 0, tree.y1 - 0.6);
    const bark = this.col.trunkAt(tree, this.pos.y + 0.27);
    const radius = bark.rad + RADIUS;
    this.climb.orbit = -side * dt * 0.65 / radius;
    this.yaw += this.climb.orbit;
    this.pos.x = bark.x - Math.sin(this.yaw) * radius;
    this.pos.z = bark.z - Math.cos(this.yaw) * radius;
    const ground = this.col.groundAt(this.pos.x, this.pos.z, RADIUS, oldY + STEP);
    if (jump || (up < 0 && this.pos.y <= ground)) {
      this.climb = null;
      this.gripDelay = 0.45;
      this.yaw += Math.PI;
      this.tilt = 0;
      this.grounded = !jump;
      if (jump) {
        this.vy = JUMP * 0.65;
        this.speed = 3.6;
        this.events.push('jump');
      } else this.pos.y = ground;
      this.sync();
      this.cat.animate(dt, { grounded: this.grounded, vy: this.vy });
      return;
    }
    this.tilt = Math.min(Math.PI / 2, this.tilt + dt * 8);
    this.sync();
    const vertical = (this.pos.y - oldY) / Math.max(dt, 0.0001);
    this.cat.animate(dt, { grounded: true, climbing: true, reverse: vertical < 0,
      speed: Math.hypot(vertical, side * 0.65) });
  }

  update(dt, input, camYaw) {
    const ev = this.events; ev.length = 0;
    let ix = 0, iz = 0;
    if (!this.frozen) {
      if (input.down('KeyW', 'ArrowUp')) iz += 1;
      if (input.down('KeyS', 'ArrowDown')) iz -= 1;
      if (input.down('KeyA', 'ArrowLeft')) ix += 1;
      if (input.down('KeyD', 'ArrowRight')) ix -= 1;
    }
    // touch joystick: analog, pushed to the edge = run
    const st = input.stick;
    const stickLen = st ? Math.hypot(st.x, st.y) : 0;
    if (!this.frozen && stickLen > 0.15) { ix = -st.x; iz = -st.y; }
    const len = Math.hypot(ix, iz);
    const run = input.down('ShiftLeft', 'ShiftRight') || stickLen > 0.92;
    const target = len > 0 ? (run ? 4.6 : 1.7 * (stickLen > 0.15 ? Math.min(1, 0.35 + stickLen) : 1)) : 0;
    // camera-relative direction
    const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
    const rx = fz, rz = -fx; // right-hand side vector for +ix (A = left on screen)
    let dx = 0, dz = 0;
    if (len > 0) { dx = (fx * iz + rx * ix) / len; dz = (fz * iz + rz * ix) / len; }
    this.gripDelay = Math.max(0, this.gripDelay - dt);
    const jump = input.hit('Space') && !this.frozen;
    if (!this.climb && this.grounded && len && !jump && !this.gripDelay && !this.napping)
      this.tryGrip(ix, iz, dx, dz);
    if (this.climb) {
      this.climbStep(dt, ix, iz, target, jump);
      return ev;
    }
    let turn = 0;
    if (len > 0) {
      if (this.napping) { this.napping = false; ev.push('wake'); }
      const want = Math.atan2(dx, dz);
      let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      const rate = this.grounded ? 9 : 4;
      const step = Math.sign(d) * Math.min(Math.abs(d), rate * dt);
      this.yaw += step; turn = step / Math.max(dt, 1e-4) / rate;
      this.idle = 0;
    } else this.idle += dt;
    // accelerate along facing (cats turn then go)
    const facingDot = len > 0 ? Math.max(0, Math.cos(Math.atan2(dx, dz) - this.yaw)) : 0;
    const acc = this.grounded ? 10 : 3;
    this.speed += ((target * (0.3 + 0.7 * facingDot)) - this.speed) * Math.min(1, acc * dt);
    this.vel.set(Math.sin(this.yaw) * this.speed, 0, Math.cos(this.yaw) * this.speed);

    if (jump && this.grounded) {
      this.vy = JUMP; this.grounded = false; ev.push('jump');
      if (this.napping) { this.napping = false; ev.push('wake'); }
      this.idle = 0;
    }

    // integrate
    const prevY = this.pos.y;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    this.vy -= GRAV * dt;
    this.pos.y += this.vy * dt;
    this.col.resolve(this.pos, RADIUS, HEIGHT, STEP);
    const ground = this.col.groundAt(this.pos.x, this.pos.z, RADIUS, Math.max(prevY, this.pos.y) + STEP);
    if (this.pos.y <= ground) {
      if (!this.grounded && this.vy < -2.5) ev.push('land');
      this.pos.y = ground; this.vy = 0; this.grounded = true;
    } else if (this.grounded && this.pos.y - ground < STEP && this.vy <= 0) {
      this.pos.y = ground; this.vy = 0; // step down smoothly
    } else {
      this.grounded = false;
    }

    // footsteps
    if (this.grounded && this.speed > 0.3) {
      this.stepPhase += dt * this.speed / 0.22;
      if (this.stepPhase > 1) { this.stepPhase -= 1; ev.push('step'); }
    }

    this.sync();
    this.cat.animate(dt, {
      speed: this.grounded ? this.speed : 0, grounded: this.grounded, vy: this.vy,
      sitting: this.idle > 3.5, napping: this.napping, turn,
    });
    return ev;
  }
}

export class FollowCam {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0; this.pitch = 0.32; this.dist = 2.4; this.curDist = 2.4;
    this.target = new THREE.Vector3();
    this.ray = new THREE.Raycaster();
    this.auto = 0; // seconds of cinematic orbit (nap ending)
  }

  update(dt, input, focus, blockers, playerYaw, moving) {
    const sens = 0.0026;
    this.yaw -= input.dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + input.dy * sens, -0.25, 1.25);
    this.dist = THREE.MathUtils.clamp(this.dist + input.wheel * 0.35, 1.0, 7);
    // keyboard look (Q/E are used; use comma/period for rotate)
    if (input.down('KeyJ')) this.yaw += 1.8 * dt;
    if (input.down('KeyL')) this.yaw -= 1.8 * dt;
    // gentle auto-follow behind the cat when moving and mouse idle
    if (moving && !input.dx && !this.auto) {
      let d = (playerYaw) - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 0.6);
    }
    if (this.auto > 0) { this.yaw += dt * 0.12; this.pitch += (0.45 - this.pitch) * dt * 0.5; this.dist += (4.2 - this.dist) * dt * 0.4; }
    this.target.lerp(focus, 1 - Math.exp(-12 * dt));
    const dir = new THREE.Vector3(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    let want = this.dist;
    this.ray.set(this.target, dir); this.ray.far = this.dist + 0.3;
    const hit = this.ray.intersectObjects(blockers, false)[0];
    if (hit) want = Math.max(0.5, hit.distance - 0.3);
    this.curDist += (want - this.curDist) * (want < this.curDist ? 1 : 1 - Math.exp(-3 * dt));
    const p = this.target.clone().addScaledVector(dir, this.curDist);
    if (p.y < 0.12) p.y = 0.12;
    this.camera.position.copy(p);
    this.camera.lookAt(this.target);
  }
}

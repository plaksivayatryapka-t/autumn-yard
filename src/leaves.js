import { FOLIAGE_LAYER } from './post.js';
import * as THREE from 'three';
import { groundLeafAtlas, softDot } from './textures.js';

const rnd = (a, b) => a + Math.random() * (b - a);

const LEAF_COLORS = [
  [0.95, 0.72, 0.16], [0.92, 0.62, 0.12], [0.98, 0.8, 0.28], [0.85, 0.55, 0.15],
  [0.7, 0.45, 0.18], [0.55, 0.36, 0.17], [0.9, 0.45, 0.12], [0.8, 0.7, 0.25], [0.62, 0.52, 0.22],
];

// Shared material: atlas cell chosen per instance via aCell attribute
function leafMaterial(atlas) {
  const m = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv = uv * 0.5 + vec2(mod(aCell, 2.0) * 0.5, floor(aCell / 2.0) * 0.5);`);
  };
  return m;
}

function bentLeafGeo(size = 1) {
  const g = new THREE.PlaneGeometry(size, size, 2, 2);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, (x * x) * 0.9 / size + Math.abs(z) * 0.08); // slight curl
  }
  g.computeVertexNormals();
  return g;
}

export class GroundLeaves {
  // surfaceY(x,z) gives ground height; density(x,z) -> 0..1 weight
  constructor(scene, count, area, density, surfaceY, shadowFn) {
    this.atlas = groundLeafAtlas();
    this.count = count;
    const geo = bentLeafGeo(1);
    const cells = new Float32Array(count);
    this.mesh = new THREE.InstancedMesh(geo, leafMaterial(this.atlas), count);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.data = [];
    const m = new THREE.Matrix4();
    let i = 0, guard = 0;
    while (i < count && guard++ < count * 40) {
      const x = rnd(area.minX, area.maxX), z = rnd(area.minZ, area.maxZ);
      if (Math.random() > density(x, z)) continue;
      const s = rnd(0.07, 0.11);
      const d = {
        p: new THREE.Vector3(x, surfaceY(x, z) + 0.018 + Math.random() * 0.01, z),
        rot: new THREE.Euler(rnd(-0.25, 0.25), rnd(0, Math.PI * 2), rnd(-0.25, 0.25)),
        s, v: new THREE.Vector3(), w: 0, active: false, ground: 0,
      };
      d.ground = d.p.y;
      this.data.push(d);
      cells[i] = Math.random() < 0.6 ? 0 : Math.random() < 0.5 ? 1 : Math.random() < 0.3 ? 2 : 3;
      const c = LEAF_COLORS[(Math.random() * LEAF_COLORS.length) | 0];
      const b = rnd(0.8, 1.05);
      this.mesh.setColorAt(i, new THREE.Color(c[0] * b, c[1] * b, c[2] * b));
      this._write(i, m);
      i++;
    }
    this.mesh.count = i;
    this.mesh.userData = { fullCount: i, kind: 'leaves' };
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.layers.set(FOLIAGE_LAYER);
    scene.add(this.mesh);
    this.active = new Set();
    // spatial grid for kicking
    this.cell = 1.0;
    this.grid = new Map();
    this.data.forEach((d, idx) => {
      const k = this._key(d.p.x, d.p.z);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(idx);
    });
    this.surfaceY = surfaceY;
    this._m = m;
    void shadowFn;
  }

  _key(x, z) { return `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`; }

  _write(i, m) {
    const d = this.data[i];
    m.compose(d.p, new THREE.Quaternion().setFromEuler(d.rot), new THREE.Vector3(d.s, d.s, d.s));
    this.mesh.setMatrixAt(i, m);
  }

  // Cat running through leaves kicks them up
  kick(pos, vel, speed) {
    if (speed < 1.2) return 0;
    let kicked = 0;
    const r = 0.28 + speed * 0.03;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = this.grid.get(`${Math.floor(pos.x / this.cell) + dx},${Math.floor(pos.z / this.cell) + dz}`);
      if (!list) continue;
      for (const idx of list) {
        const d = this.data[idx];
        if (d.active) continue;
        const ddx = d.p.x - pos.x, ddz = d.p.z - pos.z;
        if (ddx * ddx + ddz * ddz > r * r) continue;
        if (Math.abs(d.p.y - pos.y) > 0.3) continue;
        if (Math.random() > 0.35 * (speed / 4)) continue;
        d.active = true;
        const f = speed * rnd(0.25, 0.5);
        d.v.set(vel.x * 0.35 + ddx * f * 2, rnd(0.6, 1.6) * (speed / 4 + 0.3), vel.z * 0.35 + ddz * f * 2);
        d.w = rnd(-8, 8);
        this.active.add(idx);
        kicked++;
      }
    }
    return kicked;
  }

  update(dt) {
    if (!this.active.size) return;
    for (const idx of this.active) {
      const d = this.data[idx];
      d.v.y -= 4.0 * dt; // light, draggy
      d.v.multiplyScalar(1 - 1.8 * dt);
      d.p.addScaledVector(d.v, dt);
      d.rot.x += d.w * dt; d.rot.z += d.w * 0.7 * dt;
      const gy = this.surfaceY(d.p.x, d.p.z) + 0.018;
      if (d.p.y <= gy && d.v.y < 0) {
        d.p.y = gy; d.active = false;
        d.rot.x = rnd(-0.25, 0.25); d.rot.z = rnd(-0.25, 0.25);
        this.active.delete(idx);
      }
      this._write(idx, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Leaves drifting down from tree crowns
export class FallingLeaves {
  constructor(scene, crowns, count, atlas, surfaceY) {
    this.crowns = crowns.filter((c) => c.kind !== 'lilac');
    const geo = bentLeafGeo(1);
    const cells = new Float32Array(count);
    this.mesh = new THREE.InstancedMesh(geo, leafMaterial(atlas), count);
    this.mesh.castShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.p = [];
    this.surfaceY = surfaceY;
    for (let i = 0; i < count; i++) {
      cells[i] = Math.random() < 0.7 ? 0 : 1;
      const c = LEAF_COLORS[(Math.random() * 5) | 0];
      this.mesh.setColorAt(i, new THREE.Color(...c));
      this.p.push(this._spawn({}, true));
    }
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    this.mesh.userData = { fullCount: count, kind: 'falling' };
    this.mesh.layers.set(FOLIAGE_LAYER);
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._s = new THREE.Vector3();
  }
  _spawn(o, initial) {
    const c = this.crowns[(Math.random() * this.crowns.length) | 0];
    const a = rnd(0, Math.PI * 2), r = Math.sqrt(Math.random()) * c.r;
    o.pos = new THREE.Vector3(c.x + Math.cos(a) * r, c.y + rnd(-c.r * 0.5, c.r * 0.3), c.z + Math.sin(a) * r);
    if (initial) o.pos.y = rnd(0.5, o.pos.y);
    o.vy = -rnd(0.5, 0.9);
    o.ph = rnd(0, 10); o.f = rnd(1.5, 3); o.amp = rnd(0.3, 0.8);
    o.rest = 0; o.s = rnd(0.05, 0.08);
    o.spin = rnd(-3, 3);
    return o;
  }
  update(dt, t, wind) {
    for (let i = 0; i < this.p.length; i++) {
      const o = this.p[i];
      if (o.rest > 0) {
        o.rest -= dt;
        if (o.rest <= 0) this._spawn(o);
      } else {
        o.ph += dt * o.f;
        o.pos.x += (Math.sin(o.ph) * o.amp + wind.x) * dt;
        o.pos.z += (Math.cos(o.ph * 0.7) * o.amp * 0.6 + wind.z) * dt;
        o.pos.y += o.vy * dt * (0.7 + 0.3 * Math.abs(Math.cos(o.ph)));
        const gy = this.surfaceY(o.pos.x, o.pos.z) + 0.01;
        if (o.pos.y < gy) { o.pos.y = gy; o.rest = rnd(2, 6); }
      }
      const flat = o.rest > 0;
      this._e.set(flat ? 0.1 : Math.sin(o.ph) * 1.1, o.ph * o.spin * 0.3, flat ? 0.1 : Math.cos(o.ph * 1.3) * 0.8);
      this._q.setFromEuler(this._e);
      const sc = flat ? o.s * Math.min(1, o.rest) : o.s;
      this._m.compose(o.pos, this._q, this._s.set(sc, sc, sc));
      this.mesh.setMatrixAt(i, this._m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---- Collectibles ----
export function mapleLeafMesh() {
  const s = new THREE.Shape();
  const deg = Math.PI / 180;
  const tips = [150, -150, -90, -30, 30].map((a) => a * deg);
  const len = [0.62, 0.9, 1.0, 0.9, 0.62];
  s.moveTo(0, -0.18);
  s.lineTo(Math.cos(-60 * deg) * 0.3, Math.sin(-60 * deg) * 0.3);
  for (let i = 4; i >= 0; i--) {
    const a = -tips[i], r = len[i];
    s.lineTo(Math.cos(a - 12 * deg) * r * 0.7, Math.sin(a - 12 * deg) * r * 0.7);
    s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    s.lineTo(Math.cos(a + 12 * deg) * r * 0.7, Math.sin(a + 12 * deg) * r * 0.7);
    if (i > 0) { const na = a + 30 * deg; s.lineTo(Math.cos(na) * 0.36, Math.sin(na) * 0.36); }
  }
  s.lineTo(Math.cos(-120 * deg) * 0.3, Math.sin(-120 * deg) * 0.3);
  s.closePath();
  const g = new THREE.ShapeGeometry(s, 4);
  g.rotateX(-Math.PI / 2);
  g.scale(0.11, 0.11, 0.11);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, Math.abs(pos.getX(i)) * 0.25);
  g.computeVertexNormals();
  const stem = new THREE.CylinderGeometry(0.0025, 0.0025, 0.07, 4); stem.rotateX(Math.PI / 2); stem.translate(0, 0.002, 0.045);
  const mat = new THREE.MeshStandardMaterial({ color: 0xe0501a, roughness: 0.6, side: THREE.DoubleSide, emissive: 0xff5a10, emissiveIntensity: 0.25 });
  const grp = new THREE.Group();
  const leaf = new THREE.Mesh(g, mat); leaf.castShadow = true; grp.add(leaf);
  grp.add(new THREE.Mesh(stem, new THREE.MeshStandardMaterial({ color: 0x7a3a12 })));
  grp.userData.mat = mat;
  return grp;
}

export function appleMesh() {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(0.04, 18, 14);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), r = Math.hypot(p.getX(i), p.getZ(i));
    p.setY(i, y * 0.88 - Math.max(0, 0.012 - r * 0.3) * (y > 0 ? 1 : -0.5));
  }
  geo.computeVertexNormals();
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  const grd = x.createLinearGradient(0, 0, 0, 64); grd.addColorStop(0, '#b8241c'); grd.addColorStop(0.6, '#c8401e'); grd.addColorStop(1, '#a9b33a');
  x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 80; i++) { x.fillStyle = `rgba(255,220,120,${Math.random() * 0.3})`; x.fillRect(Math.random() * 64, Math.random() * 64, 1, 4); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.35, clearcoat: 0.6, emissive: 0x401000, emissiveIntensity: 0.2 });
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.position.y = 0.035; g.add(m);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.025, 4), new THREE.MeshStandardMaterial({ color: 0x4a3018 }));
  stem.position.y = 0.075; stem.rotation.z = 0.3; g.add(stem);
  g.userData.mat = mat;
  return g;
}

// Little sparkles around an item so it can be spotted from afar
export class Sparkles {
  constructor(scene, n = 120) {
    const geo = new THREE.BufferGeometry();
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.vel = [];
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      map: softDot(), size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd27a, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < n; i++) { this.vel.push(new THREE.Vector3()); this.pos[i * 3 + 1] = -100; }
    this.i = 0;
  }
  emit(p, spread = 0.15, up = 0.25, count = 1) {
    for (let k = 0; k < count; k++) {
      const i = this.i++ % this.n;
      this.pos[i * 3] = p.x + rnd(-spread, spread);
      this.pos[i * 3 + 1] = p.y + rnd(0, spread);
      this.pos[i * 3 + 2] = p.z + rnd(-spread, spread);
      this.vel[i].set(rnd(-0.05, 0.05), rnd(up * 0.5, up), rnd(-0.05, 0.05));
      this.life[i] = rnd(0.6, 1.2);
    }
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -100; continue; }
      this.pos[i * 3] += this.vel[i].x * dt;
      this.pos[i * 3 + 1] += this.vel[i].y * dt;
      this.pos[i * 3 + 2] += this.vel[i].z * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

// Leaf nest that grows as leaves are added (0..1)
export class Nest {
  constructor(scene, pos, atlas) {
    this.group = new THREE.Group(); this.group.position.copy(pos); this.group.scale.setScalar(1.45);
    scene.add(this.group);
    const n = 260;
    const geo = bentLeafGeo(1);
    const cells = new Float32Array(n);
    this.mesh = new THREE.InstancedMesh(geo, leafMaterial(atlas), n);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.items = [];
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const f = i / n; // order of appearance: base ring first, dome later
      const a = rnd(0, Math.PI * 2);
      const h = Math.pow(f, 0.8);
      const r = (1 - h * 0.75) * 0.3 * Math.sqrt(rnd(0.3, 1));
      const p = new THREE.Vector3(Math.cos(a) * r, h * 0.2 + 0.01, Math.sin(a) * r * 0.9);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(-0.6, 0.6), rnd(0, 6.3), rnd(-0.6, 0.6)));
      const s = rnd(0.07, 0.11);
      m.compose(p, q, new THREE.Vector3(s, s, s));
      this.mesh.setMatrixAt(i, m);
      cells[i] = Math.random() < 0.5 ? 2 : (Math.random() * 2) | 0;
      const c = LEAF_COLORS[(Math.random() * LEAF_COLORS.length) | 0];
      this.mesh.setColorAt(i, new THREE.Color(...c));
    }
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    this.mesh.count = 20;
    this.mesh.layers.set(FOLIAGE_LAYER);
    this.group.add(this.mesh);
    this.n = n;
    this.fill = 0;
    this.shown = 20;
    // entrance hole (dark) visible once the dome is up
    this.hole = new THREE.Mesh(new THREE.CircleGeometry(0.07, 16), new THREE.MeshBasicMaterial({ color: 0x120c06 }));
    this.hole.position.set(0, 0.07, 0.24); this.hole.rotation.x = -0.25; this.hole.visible = false;
    this.group.add(this.hole);
  }
  setFill(f) { this.fill = f; }
  update(dt) {
    const target = Math.round(20 + this.fill * (this.n - 20));
    if (this.shown < target) this.shown = Math.min(target, this.shown + dt * 80);
    this.mesh.count = Math.floor(this.shown);
    this.hole.visible = this.fill > 0.7;
  }
}

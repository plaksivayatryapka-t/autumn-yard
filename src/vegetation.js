import { FOLIAGE_LAYER } from './post.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { birchBark, birchBase, darkBark, leafCluster, birchStrands, grassCard } from './textures.js';

export const windUniforms = { uTime: { value: 0 }, uWind: { value: 1 } };

const rnd = (a, b) => a + Math.random() * (b - a);
const UP = new THREE.Vector3(0, 1, 0);

// Inject wind sway (and optional crown normals) into a standard/depth material.
function windify(mat, { crown = false, amp = 0.06, heightScale = 0 } = {}) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = windUniforms.uTime;
    sh.uniforms.uWind = windUniforms.uWind;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime; uniform float uWind;
        ${crown ? 'attribute vec3 aDir; varying vec3 vCrown;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec3 ip = instanceMatrix[3].xyz;
          #else
            vec3 ip = (modelMatrix * vec4(position, 1.0)).xyz;
          #endif
          float h = ${heightScale > 0 ? `clamp(position.y * ${heightScale.toFixed(3)}, 0.0, 1.0)` : '1.0'};
          float ph = ip.x * 0.37 + ip.z * 0.29;
          float w = sin(uTime * 1.7 + ph) * 0.6 + sin(uTime * 3.1 + ph * 2.3) * 0.3 + sin(uTime * 0.6 + ph * 0.5) * 0.8;
          transformed.x += w * ${amp.toFixed(3)} * h * uWind;
          transformed.z += cos(uTime * 1.3 + ph) * ${(amp * 0.6).toFixed(3)} * h * uWind;
        }`);
    if (crown) {
      sh.vertexShader = sh.vertexShader.replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        transformedNormal = normalize(normalMatrix * normalize(aDir + 0.35 * objectNormal));`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal = normalize(vNormal);`);
    }
  };
  return mat;
}

function limbGeo(p0, p1, r0, r1, radial = 7) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 1, true);
  g.translate(0, len / 2, 0);
  // scale UVs so bark tiles along length
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len / (r0 * 8 + 0.2));
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  g.applyQuaternion(q);
  g.translate(p0.x, p0.y, p0.z);
  return g;
}

const PALETTES = {
  birch: ['#f6d43a', '#ffe066', '#ecc52c', '#f4d54e', '#e0b928', '#d2c43e', '#fbe27a', '#e9a922'],
  birchGreen: ['#f0d040', '#d2c43e', '#b4b03a', '#e6c03a', '#a9a83a', '#f6dc5a'],
  maple: ['#e2551b', '#d9381e', '#f08a24', '#c62f1d', '#f2a93b', '#e8742a'],
  lilac: ['#4f6b2a', '#5c7a30', '#6b8435', '#7d8a3a', '#8a8f3c', '#5f7330'],
  shrub: ['#8a6a2a', '#9c6b2d', '#6f7a32', '#b07a2e', '#a0862f'],
  poplar: ['#e0c13a', '#d4b030', '#c7a12a', '#e9cf55', '#bfa640'],
};

export class Vegetation {
  constructor(scene) {
    this.scene = scene;
    this.cards = {}; // kind -> {mats:[], dirs:[], cols:[]}
    this.bark = { birch: [], dark: [], base: [] };
    this.strapGeos = [];
    this.tufts = [];
    this.trunks = []; // {x,z,r} for camera / leaf spawn
    this.crowns = []; // {x,y,z,r,kind}
  }

  _card(kind, pos, size, dir, tint = 1, hang = false) {
    const c = (this.cards[kind] ||= { mats: [], dirs: [], cols: [] });
    const m = new THREE.Matrix4();
    const q = hang
      // hanging strand: upright, facing outward-ish, slight tilt
      ? new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(-0.25, 0.25), Math.atan2(dir.x, dir.z) + rnd(-0.9, 0.9), rnd(-0.15, 0.15), 'YXZ'))
      : new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(0, Math.PI * 2), rnd(0, Math.PI * 2), rnd(0, Math.PI * 2)));
    m.compose(pos, q, new THREE.Vector3(size, size, size));
    c.mats.push(m);
    c.dirs.push(dir.x, dir.y, dir.z);
    const t = tint * rnd(0.85, 1.1);
    c.cols.push(t, t, t);
  }

  // Birch: slender white trunk with a dark fissured foot, upward-angled limbs and
  // curtains of thin hanging twigs (weeping habit), airy crown with sky between strands.
  birch(x, z, height = rnd(11, 15), opts = {}) {
    const kind = opts.green ? 'birchGreen' : 'birch';
    const geos = this.bark.birch;
    const lean = new THREE.Vector3(rnd(-0.07, 0.07), 1, rnd(-0.07, 0.07)).normalize();
    const r0 = height * 0.019;
    const trunk = [];
    let p = new THREE.Vector3(x, -0.1, z);
    const segs = 8;
    const bend = new THREE.Vector3(rnd(-1, 1), 0, rnd(-1, 1)).multiplyScalar(0.08);
    for (let i = 0; i < segs; i++) {
      const t = (i + 1) / segs;
      const n = p.clone().addScaledVector(lean, height / segs).addScaledVector(bend, Math.sin(t * Math.PI));
      const ra = r0 * (1 - (i / segs) * 0.85), rb = r0 * (1 - t * 0.85);
      (i === 0 ? this.bark.base : geos).push(limbGeo(p, n, ra * (i === 0 ? 1.12 : 1), rb * (i === 0 ? 1.04 : 1), 12));
      trunk.push({ p: n.clone(), r: rb });
      p = n;
    }
    this.trunks.push({ x, z, r: r0 });
    const cc = new THREE.Vector3(x + lean.x * height * 0.65, height * 0.68, z + lean.z * height * 0.65);
    const crownR = height * 0.27;
    this.crowns.push({ x: cc.x, y: cc.y, z: cc.z, r: crownR, kind });
    const nLimbs = Math.round(rnd(16, 22));
    for (let i = 0; i < nLimbs; i++) {
      const t = 0.38 + (i / nLimbs) * 0.58;
      const ti = Math.min(segs - 1, Math.floor(t * segs));
      const base = trunk[ti].p.clone().lerp(trunk[Math.max(0, ti - 1)].p, rnd(0, 1));
      const a = i * 2.39996 + rnd(-0.35, 0.35); // golden-angle spiral around the trunk
      const rise = THREE.MathUtils.lerp(0.75, 1.25, t) + rnd(-0.2, 0.2); // upper limbs steeper
      const out = new THREE.Vector3(Math.cos(a), rise, Math.sin(a)).normalize();
      const len = crownR * rnd(0.65, 1.05) * (1.15 - t * 0.55);
      const r1 = Math.max(0.012, trunk[ti].r * 0.32);
      const mid = base.clone().addScaledVector(out, len * 0.55);
      const end = mid.clone().add(new THREE.Vector3(out.x * len * 0.45, len * 0.05, out.z * len * 0.45));
      geos.push(limbGeo(base, mid, r1, r1 * 0.55, 6));
      this.bark.dark.push(limbGeo(mid, end, r1 * 0.55, r1 * 0.2, 5));
      // hanging strands from the outer part of the limb
      const strands = Math.round(rnd(11, 15) * (len / crownR + 0.4));
      for (let k = 0; k < strands; k++) {
        const s = rnd(0.25, 1);
        const q = s < 0.55 ? base.clone().lerp(mid, s / 0.55) : mid.clone().lerp(end, (s - 0.55) / 0.45);
        q.x += rnd(-0.25, 0.25); q.z += rnd(-0.25, 0.25); q.y += rnd(-0.1, 0.15);
        const dir = q.clone().sub(cc); dir.y += crownR * 0.25; dir.normalize();
        const hangLen = rnd(1.0, 2.2) * (0.8 + s * 0.4);
        // two stacked cards per strand for long curtains
        this._card(kind, q, hangLen * 0.55, dir, 0.85 + s * 0.25, true);
        if (hangLen > 1.5) this._card(kind, q.clone().add(new THREE.Vector3(rnd(-0.1, 0.1), -hangLen * 0.5, rnd(-0.1, 0.1))), hangLen * 0.5, dir, 0.8 + s * 0.2, true);
      }
    }
    // leader top
    const top = trunk[segs - 1].p;
    for (let k = 0; k < 30; k++) {
      const q = top.clone().add(new THREE.Vector3(rnd(-0.9, 0.9), rnd(-0.6, 0.4), rnd(-0.9, 0.9)));
      const dir = q.clone().sub(cc).normalize();
      this._card(kind, q, rnd(0.6, 0.9), dir, 1.05, true);
    }
    if (opts.collider) opts.collider.tree([{ p: new THREE.Vector3(x, -0.1, z), r: r0 * 1.12 }, ...trunk.slice(0, 5)]);
    return { x, z, r0, crown: cc, crownR };
  }

  // Broad maple-ish tree with dark bark
  maple(x, z, height = rnd(8, 10), opts = {}) {
    const geos = this.bark.dark;
    const r0 = height * 0.035;
    const trunkTop = new THREE.Vector3(x + rnd(-0.3, 0.3), height * 0.4, z + rnd(-0.3, 0.3));
    geos.push(limbGeo(new THREE.Vector3(x, -0.1, z), trunkTop, r0, r0 * 0.7, 10));
    this.trunks.push({ x, z, r: r0 });
    const cc = new THREE.Vector3(x, height * 0.68, z);
    const crownR = height * 0.38;
    this.crowns.push({ x: cc.x, y: cc.y, z: cc.z, r: crownR, kind: 'maple' });
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + rnd(-0.2, 0.2);
      const end = cc.clone().add(new THREE.Vector3(Math.cos(a) * crownR * 0.75, rnd(-0.5, 1.8), Math.sin(a) * crownR * 0.75));
      geos.push(limbGeo(trunkTop, end, r0 * 0.6, r0 * 0.15, 6));
    }
    const n = 340;
    for (let k = 0; k < n; k++) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1));
      if (d.lengthSq() > 1) { k--; continue; }
      const p = cc.clone().add(d.clone().multiplyScalar(crownR).multiply(new THREE.Vector3(1, 0.75, 1)));
      this._card('maple', p, rnd(1.0, 1.4), d.normalize(), 0.85 + d.y * 0.15);
    }
    if (opts.collider) opts.collider.tree([{ p: new THREE.Vector3(x, -0.1, z), r: r0 }, { p: trunkTop, r: r0 * 0.7 }]);
    return { x, z, r0, crown: cc, crownR };
  }

  // Multi-stem lilac / generic shrub
  bush(x, z, height = rnd(2.4, 3.8), kind = 'lilac', opts = {}) {
    const geos = this.bark.dark;
    const stems = kind === 'lilac' ? 6 : 3;
    const cc = new THREE.Vector3(x, height * 0.6, z);
    const r = height * (kind === 'lilac' ? 0.5 : 0.45);
    for (let i = 0; i < stems; i++) {
      const a = rnd(0, Math.PI * 2);
      const end = new THREE.Vector3(x + Math.cos(a) * r * 0.6, height * rnd(0.6, 0.95), z + Math.sin(a) * r * 0.6);
      geos.push(limbGeo(new THREE.Vector3(x + rnd(-0.1, 0.1), -0.05, z + rnd(-0.1, 0.1)), end, 0.035, 0.012, 5));
    }
    const n = Math.round(60 * (height / 3) ** 2 * (kind === 'lilac' ? 1.3 : 1));
    for (let k = 0; k < n; k++) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.8, 1), rnd(-1, 1));
      if (d.lengthSq() > 1) { k--; continue; }
      const p = cc.clone().add(d.clone().multiply(new THREE.Vector3(r, height * 0.42, r)));
      if (p.y < 0.25) p.y = 0.25 + Math.random() * 0.2;
      this._card(kind, p, rnd(0.6, 0.9) * (height / 3), d.normalize(), 0.8 + d.y * 0.2);
    }
    this.crowns.push({ x, y: cc.y, z, r, kind });
    if (opts.collider) opts.collider.cyl(x, z, r * 0.55, 0, height, 'bush');
  }

  // Daylily clump: arching strap leaves; autumn = mixed green/yellow/brown
  daylily(x, z, size = 1) {
    const n = Math.round(rnd(14, 22) * size);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2);
      const len = rnd(0.45, 0.8) * size;
      const w = 0.022 * size;
      const arch = rnd(0.5, 1.1);
      const col = new THREE.Color().setHSL(rnd(0.12, 0.26), rnd(0.4, 0.65), rnd(0.25, 0.42));
      if (Math.random() < 0.3) col.setHSL(rnd(0.08, 0.12), 0.5, rnd(0.3, 0.45)); // dried
      this.strapGeos.push(strap(x + rnd(-0.08, 0.08), z + rnd(-0.08, 0.08), a, len, w, arch, col));
    }
  }

  // Hosta: rosette of broad leaves, yellowing
  hosta(x, z, size = 1) {
    const n = Math.round(rnd(9, 14));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(-0.2, 0.2);
      const col = new THREE.Color().setHSL(rnd(0.12, 0.2), rnd(0.45, 0.65), rnd(0.22, 0.36));
      this.strapGeos.push(broadLeaf(x, z, a, rnd(0.22, 0.32) * size, rnd(0.1, 0.14) * size, col));
    }
  }

  tuft(x, z, s = 1) {
    this.tufts.push([x, z, s]);
  }

  build() {
    const leafMats = {};
    for (const [kind, data] of Object.entries(this.cards)) {
      // shuffle so lowering the instance count thins every tree evenly
      for (let i = data.mats.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [data.mats[i], data.mats[j]] = [data.mats[j], data.mats[i]];
        for (const [arr, w] of [[data.dirs, 3], [data.cols, 3]]) for (let k = 0; k < w; k++) [arr[i * w + k], arr[j * w + k]] = [arr[j * w + k], arr[i * w + k]];
      }
      const pal = PALETTES[kind];
      const isBirch = kind === 'birch' || kind === 'birchGreen';
      const map = isBirch ? birchStrands(pal) : leafCluster(kind === 'shrub' ? 'lilac' : kind, pal);
      const mat = windify(new THREE.MeshStandardMaterial({
        map, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75,
        emissive: new THREE.Color(kind === 'lilac' ? 0x0b1203 : 0x2a1a02), emissiveIntensity: 1,
      }), { crown: true, amp: 0.05 });
      const depth = windify(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.45, side: THREE.DoubleSide }), { amp: 0.05 });
      const geo = isBirch ? new THREE.PlaneGeometry(0.7, 1).translate(0, -0.5, 0) : new THREE.PlaneGeometry(1, 1);
      geo.setAttribute('aDir', new THREE.InstancedBufferAttribute(new Float32Array(data.dirs), 3));
      const im = new THREE.InstancedMesh(geo, mat, data.mats.length);
      data.mats.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(data.cols), 3);
      im.customDepthMaterial = depth;
      im.castShadow = true; im.receiveShadow = true;
      im.frustumCulled = false;
      im.userData = { fullCount: data.mats.length, kind: 'cards' };
      im.layers.set(FOLIAGE_LAYER);
      this.scene.add(im);
      leafMats[kind] = mat;
    }
    const birchMat = new THREE.MeshStandardMaterial({ map: birchBark(), roughness: 0.85 });
    const darkMat = new THREE.MeshStandardMaterial({ map: darkBark(), roughness: 0.95 });
    const baseMat = new THREE.MeshStandardMaterial({ map: birchBase(), roughness: 0.95 });
    for (const [k, mat] of [['birch', birchMat], ['dark', darkMat], ['base', baseMat]]) {
      if (!this.bark[k].length) continue;
      const m = new THREE.Mesh(mergeGeometries(this.bark[k]), mat);
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
    }
    if (this.strapGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(this.strapGeos), windify(new THREE.MeshStandardMaterial({
        vertexColors: true, side: THREE.DoubleSide, roughness: 0.7,
      }), { amp: 0.025, heightScale: 1.5 }));
      m.castShadow = true; m.receiveShadow = true;
      this.scene.add(m);
    }
    if (this.tufts.length) {
      const g1 = new THREE.PlaneGeometry(0.5, 0.35); g1.translate(0, 0.175, 0);
      const g2 = g1.clone().rotateY(Math.PI / 2);
      const geo = mergeGeometries([g1, g2]);
      const map = grassCard();
      const mat = windify(new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }), { amp: 0.04, heightScale: 2.8 });
      const im = new THREE.InstancedMesh(geo, mat, this.tufts.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion();
      this.tufts.forEach(([x, z, s], i) => {
        q.setFromAxisAngle(UP, rnd(0, Math.PI));
        m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * rnd(0.7, 1.3), s));
        im.setMatrixAt(i, m);
      });
      im.receiveShadow = true;
      im.layers.set(FOLIAGE_LAYER);
      this.scene.add(im);
    }
  }
}

// Arching strap leaf as a ribbon with vertex colours
function strap(x, z, angle, len, w, arch, col) {
  const segs = 6;
  const pos = [], colors = [], idx = [];
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const px = -dz, pz = dx; // width direction
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const up = Math.sin(t * Math.PI * 0.5 * (1.2 / arch)) * len * 0.7 * (1 - t * t * 0.6 * arch);
    const outd = t * len * 0.75 * arch;
    const cx = x + dx * outd, cz = z + dz * outd, cy = Math.max(0.01, up + 0.01);
    const ww = w * (1 - t * 0.85);
    pos.push(cx - px * ww, cy, cz - pz * ww, cx + px * ww, cy, cz + pz * ww);
    const k = 0.7 + t * 0.45;
    const tipBrown = t > 0.75 ? 0.75 : 1;
    colors.push(col.r * k * tipBrown, col.g * k * tipBrown * (t > 0.75 ? 0.85 : 1), col.b * k, col.r * k * tipBrown, col.g * k * tipBrown, col.b * k);
    if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((segs + 1) * 4), 2));
  return g;
}

function broadLeaf(x, z, angle, len, w, col) {
  const segs = 6;
  const pos = [], colors = [], idx = [];
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const px = -dz, pz = dx;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const out = 0.03 + t * len;
    const y = 0.04 + Math.sin(t * Math.PI * 0.9) * len * 0.45;
    const ww = Math.sin(Math.min(1, t * 1.15) * Math.PI) * w + 0.005;
    const cx = x + dx * out, cz = z + dz * out;
    pos.push(cx - px * ww, y - ww * 0.3, cz - pz * ww, cx, y, cz, cx + px * ww, y - ww * 0.3, cz + pz * ww);
    const k = 0.75 + t * 0.35;
    for (let j = 0; j < 3; j++) colors.push(col.r * k * (j === 1 ? 1.08 : 1), col.g * k, col.b * k);
    if (i < segs) {
      const a = i * 3;
      idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3, a + 1, a + 2, a + 4, a + 2, a + 5, a + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((segs + 1) * 6), 2));
  return g;
}

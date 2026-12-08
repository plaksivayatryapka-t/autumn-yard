import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { pbr, worldUVBox, grime, noticeBoard, yellowBoard } from './textures.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function paint(color, rough = 0.6, metal = 0.2) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map: grime('#ffffff', 0.22) });
}

function shadowed(m, cast = true, recv = true) {
  m.castShadow = cast; m.receiveShadow = recv;
  return m;
}

// ---------- Windows are instanced across all buildings ----------
export class WindowBatch {
  constructor() { this.frames = []; this.glass = []; this.sills = []; this.glassCols = []; }
  // centre position on wall, outward normal (axis aligned), width, height
  // p: centre of the opening on the inner (glass) plane; depth: reveal depth in front of it
  add(p, n, w = 1.35, h = 1.5, depth = 0) {
    const yaw = Math.atan2(n.x, n.z);
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw);
    const m = (off, s) => new THREE.Matrix4().compose(p.clone().addScaledVector(n, off), q, s);
    this.frames.push(m(0.05, V(w, h, 1)));
    this.glass.push(m(0.02, V(w - 0.14, h - 0.14, 1)));
    const sill = p.clone(); sill.y -= h / 2 + 0.025;
    const sd = depth + 0.1; // sill reaches through the reveal and sticks out 5 cm
    this.sills.push(new THREE.Matrix4().compose(sill.addScaledVector(n, sd / 2 + 0.03), q, V(w + 0.08, 1, sd / 0.22)));
    const r = Math.random();
    // some windows with curtains / lit / plain dark glass
    const c = r < 0.25 ? [0.55, 0.5, 0.45] : r < 0.35 ? [0.6, 0.45, 0.32] : [0.16, 0.19, 0.22];
    this.glassCols.push(...c);
  }
  build(scene) {
    // frame: a hollow square (4 thin boxes) + cross mullion
    const t = 0.07;
    const parts = [
      new THREE.BoxGeometry(1, t, 0.08).translate(0, 0.5 - t / 2, 0),
      new THREE.BoxGeometry(1, t, 0.08).translate(0, -0.5 + t / 2, 0),
      new THREE.BoxGeometry(t, 1, 0.08).translate(0.5 - t / 2, 0, 0),
      new THREE.BoxGeometry(t, 1, 0.08).translate(-0.5 + t / 2, 0, 0),
      new THREE.BoxGeometry(t * 0.8, 1, 0.06).translate(0.05, 0, 0),
      new THREE.BoxGeometry(0.55, t * 0.8, 0.06).translate(-0.22, 0.18, 0),
    ];
    // Non-uniform instance scale would thicken bars; acceptable for small windows.
    const frameGeo = mergeGeometries(parts);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0xf1efe9, roughness: 0.45 });
    const fm = new THREE.InstancedMesh(frameGeo, frameMat, this.frames.length);
    this.frames.forEach((m, i) => fm.setMatrixAt(i, m));
    scene.add(shadowed(fm));

    const glassMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0.0, envMapIntensity: 1.6 });
    const gm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), glassMat, this.glass.length);
    this.glass.forEach((m, i) => gm.setMatrixAt(i, m));
    gm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.glassCols), 3);
    gm.receiveShadow = true;
    scene.add(gm);

    const sm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 0.22), new THREE.MeshStandardMaterial({ color: 0x9a9a98, roughness: 0.5, metalness: 0.4 }), this.sills.length);
    this.sills.forEach((m, i) => sm.setMatrixAt(i, m));
    scene.add(shadowed(sm));
  }
}

// Facade layer with openings: grid-decompose the face around the holes into boxes,
// then give the merged mesh world-space UVs so the bricks run continuously.
function facadeSlab(holes, len, v0, v1, depth, origin, along, n) {
  const us = new Set([-len / 2, len / 2]), vs = new Set([v0, v1]);
  for (const h of holes) { us.add(h.u0); us.add(h.u1); vs.add(Math.max(v0, Math.min(v1, h.v0))); vs.add(Math.max(v0, Math.min(v1, h.v1))); }
  const U = [...us].sort((a, b) => a - b), Vv = [...vs].sort((a, b) => a - b);
  const inHole = (u, v) => holes.some((h) => u > h.u0 && u < h.u1 && v > h.v0 && v < h.v1);
  const geos = [];
  const yaw = Math.atan2(n.x, n.z);
  for (let j = 0; j < Vv.length - 1; j++) {
    const va = Vv[j], vb = Vv[j + 1];
    if (vb - va < 1e-4) continue;
    let runStart = null;
    for (let i = 0; i <= U.length - 1; i++) {
      const solid = i < U.length - 1 && !inHole((U[i] + U[i + 1]) / 2, (va + vb) / 2) && U[i + 1] - U[i] > 1e-4;
      if (solid && runStart === null) runStart = U[i];
      if (!solid && runStart !== null) {
        const ua = runStart, ub = U[i];
        const g = new THREE.BoxGeometry(ub - ua, vb - va, depth);
        g.rotateY(yaw);
        const c = origin.clone().addScaledVector(along, (ua + ub) / 2).addScaledVector(n, depth / 2);
        g.translate(c.x, (va + vb) / 2, c.z);
        geos.push(g);
        runStart = null;
      }
    }
  }
  const geo = mergeGeometries(geos);
  const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const ax = Math.abs(N.getX(i)), ay = Math.abs(N.getY(i));
    const u = ax > 0.5 ? z : ay > 0.5 ? x : x;
    const v = ay > 0.5 ? z : y;
    UV.setXY(i, u / 2.2, v / 2.2);
  }
  return geo;
}

// ---------- Apartment building ----------
// Axis-aligned. faces: list of {side:'n'|'s'|'e'|'w', entrances:[offsets along face]}
export function building(scene, col, windows, o) {
  const { x0, x1, z0, z1, floors = 5, brick = 'cream', faces = [] } = o;
  const fh = 2.9, plinth = 0.8;
  const H = plinth + floors * fh + 0.4;
  const w = x1 - x0, d = z1 - z0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const g = new THREE.Group();
  const wallMat = brick === 'cream'
    ? pbr('brick_wall_003', 1, 1, { color: 0xfff6e6, metalness: 0, sat: 0.5, bright: 1.4 })
    : pbr('brick_wall_001', 1, 1, { color: 0xffe6d8, metalness: 0, sat: 1.0, bright: 1.5, lift: ['#7a3420', 0.65] });
  const wall = shadowed(new THREE.Mesh(worldUVBox(w, H - plinth, d, 2.2), wallMat));
  wall.position.set(cx, plinth + (H - plinth) / 2, cz);
  g.add(wall);
  const plMat = pbr('concrete_wall_003', 1, 1, { color: 0xc8c2b8, metalness: 0 });
  const pl = shadowed(new THREE.Mesh(worldUVBox(w + 0.12, plinth, d + 0.12, 2), plMat));
  pl.position.set(cx, plinth / 2, cz);
  g.add(pl);
  // roof cap + slight pitched roof
  const cap = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.25, d + 0.4), new THREE.MeshStandardMaterial({ color: 0x6d6b68, roughness: 0.9 })));
  cap.position.set(cx, H + 0.1, cz);
  g.add(cap);
  // gable roof: triangle profile across the short side, extruded along the ridge
  const ridgeX = w >= d;
  const span = (ridgeX ? d : w) / 2 + 0.45, len = (ridgeX ? w : d) + 0.6;
  const prof = new THREE.Shape([new THREE.Vector2(-span, 0), new THREE.Vector2(span, 0), new THREE.Vector2(0, Math.min(3.4, span * 0.5))]);
  const roofGeo = new THREE.ExtrudeGeometry(prof, { depth: len, bevelEnabled: false });
  roofGeo.translate(0, 0, -len / 2);
  if (ridgeX) roofGeo.rotateY(Math.PI / 2);
  const roof = shadowed(new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0x7d6556, roughness: 0.75, metalness: 0.15, map: grime('#ffffff', 0.35) })));
  roof.position.set(cx, H + 0.2, cz);
  g.add(roof);
  // floor-line banding
  const bandMat = new THREE.MeshStandardMaterial({ color: brick === 'cream' ? 0xd9ccb3 : 0xa8968a, roughness: 0.9 });
  scene.add(g);
  const D = 0.22; // facade thickness in front of the glass
  col.box(cx, cz, w / 2 + D + 0.06, d / 2 + D + 0.06, 0, H, 0, 'building');
  void bandMat;

  const gasMat = new THREE.MeshStandardMaterial({ color: 0xe9b824, roughness: 0.5, metalness: 0.3 });
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0xd7d7d2, roughness: 0.5, metalness: 0.4 });

  for (const f of faces) {
    const n = { n: V(0, 0, -1), s: V(0, 0, 1), e: V(1, 0, 0), w: V(-1, 0, 0) }[f.side];
    const along = f.side === 'n' || f.side === 's' ? V(1, 0, 0) : V(0, 0, 1);
    const len = f.side === 'n' || f.side === 's' ? w : d;
    const origin = { n: V(cx, 0, z0), s: V(cx, 0, z1), e: V(x1, 0, cz), w: V(x0, 0, cz) }[f.side];
    const ents = f.entrances || [];
    const step = 3.1;
    const count = Math.floor((len - 2) / step);
    const start = -((count - 1) * step) / 2;
    const holes = [];
    const ww = 1.35, wh = 1.5;
    for (let i = 0; i < count; i++) {
      const off = start + i * step;
      const nearEnt = ents.some((e) => Math.abs(e - off) < 1.8);
      for (let fl = 0; fl < floors; fl++) {
        if (nearEnt) continue;
        const cy = plinth + fl * fh + 1.55;
        holes.push({ u0: off - ww / 2, u1: off + ww / 2, v0: cy - wh / 2, v1: cy + wh / 2 });
        const p = origin.clone().addScaledVector(along, off); p.y = cy;
        windows.add(p, n, ww, wh, D);
      }
    }
    for (const e of ents) {
      holes.push({ u0: e - 0.78, u1: e + 0.78, v0: -1, v1: 2.5 }); // door
      for (let fl = 1; fl < floors; fl++) { // stairwell windows, half a floor up
        const cy = plinth + fl * fh + 0.1;
        holes.push({ u0: e - 0.6, u1: e + 0.6, v0: cy - 0.6, v1: cy + 0.6 });
        const p = origin.clone().addScaledVector(along, e); p.y = cy;
        windows.add(p, n, 1.2, 1.2, D);
      }
    }
    const slab = shadowed(new THREE.Mesh(facadeSlab(holes, len, plinth, H, D, origin, along, n), wallMat));
    scene.add(slab);
    const plinthHoles = ents.map((e) => ({ u0: e - 0.78, u1: e + 0.78, v0: -1, v1: plinth + 1 }));
    const plSlab = shadowed(new THREE.Mesh(facadeSlab(plinthHoles, len + 0.12, 0, plinth, D + 0.06, origin, along, n), plMat));
    scene.add(plSlab);
    origin.addScaledVector(n, D); // pipes, entrances, balconies sit on the new outer surface
    // yellow gas pipe along the facade
    const gas = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len - 1, 8), gasMat);
    gas.rotation.z = along.x ? Math.PI / 2 : 0; gas.rotation.x = along.z ? Math.PI / 2 : 0;
    gas.position.copy(origin).addScaledVector(n, 0.12); gas.position.y = plinth + 2.05;
    g.add(shadowed(gas));
    // drain pipes near ends
    for (const s of [-1, 1]) {
      const dp = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, H, 8), pipeMat);
      dp.position.copy(origin).addScaledVector(along, s * (len / 2 - 0.6)).addScaledVector(n, 0.12);
      dp.position.y = H / 2;
      g.add(shadowed(dp));
    }
    for (const e of ents) {
      const p = origin.clone().addScaledVector(along, e);
      entrance(scene, col, windows, p, n, along, { brick, fh, plinth, floors, depth: D });
    }
    // a couple of balconies on cream buildings
    if (brick === 'cream' && f.balconies) {
      for (const [off, fl] of f.balconies) {
        const p = origin.clone().addScaledVector(along, off);
        balcony(g, p, n, along, plinth + fl * fh);
      }
    }
  }
  return { H };
}

function balcony(g, p, n, along, y) {
  const slab = shadowed(new THREE.Mesh(new THREE.BoxGeometry(along.x ? 2.8 : 1.1, 0.14, along.z ? 2.8 : 1.1), new THREE.MeshStandardMaterial({ color: 0x9d9890, roughness: 0.9 })));
  slab.position.copy(p).addScaledVector(n, 0.55); slab.position.y = y;
  g.add(slab);
  const panelMat = new THREE.MeshStandardMaterial({ color: 0xb9bfc2, roughness: 0.4, metalness: 0.6 });
  const front = shadowed(new THREE.Mesh(new THREE.BoxGeometry(along.x ? 2.8 : 0.04, 1.05, along.z ? 2.8 : 0.04), panelMat));
  front.position.copy(p).addScaledVector(n, 1.08); front.position.y = y + 0.6;
  g.add(front);
  const top = shadowed(new THREE.Mesh(new THREE.BoxGeometry(along.x ? 2.8 : 1.1, 0.9, along.z ? 2.8 : 1.1), new THREE.MeshStandardMaterial({ color: 0x2e3a42, roughness: 0.1, transparent: true, opacity: 0.55 })));
  top.position.copy(p).addScaledVector(n, 0.55); top.position.y = y + 1.6;
  g.add(top);
}

// Soviet "podyezd" entrance: canopy, metal door, steps, yellow handrails
function entrance(scene, col, windows, p, n, along, { brick, depth = 0 }) {
  const g = new THREE.Group();
  g.position.copy(p);
  g.rotation.y = Math.atan2(n.x, n.z); // local +z = outward
  scene.add(g);
  const conc = pbr('concrete_floor_worn_001', 1, 1, { color: 0xffffff, metalness: 0, bright: 1.5 });
  // steps (2) + landing
  const steps = [[1.25, 0.34, 0.6, 0.3], [1.25, 0.17, 0.6, 0.9]];
  for (const [hw, h, hd, zc] of steps) {
    const s = shadowed(new THREE.Mesh(worldUVBox(hw * 2, h, hd, 1), conc));
    s.position.set(0, h / 2, zc);
    g.add(s);
    const wp = s.getWorldPosition(new THREE.Vector3());
    col.box(wp.x, wp.z, along.x ? hw : hd / 2, along.x ? hd / 2 : hw, 0, h, 0, 'step');
  }
  // landing inside the door opening
  const landing = shadowed(new THREE.Mesh(worldUVBox(1.56, 0.34, depth + 0.02, 1), conc));
  landing.position.set(0, 0.17, -depth / 2); g.add(landing);
  // rubber + red mats
  const mat1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 0.5), new THREE.MeshStandardMaterial({ color: 0x8a1c22, roughness: 1 }));
  mat1.position.set(0, 0.35, 0.28); g.add(shadowed(mat1, false));
  const mat2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 0.5), new THREE.MeshStandardMaterial({ color: 0x1d1d1d, roughness: 1 }));
  mat2.position.set(-0.3, 0.18, 0.95); g.add(shadowed(mat2, false));
  // door recess (dark) + door leaves
  const recess = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.05), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 1 }));
  recess.position.set(0, 0.34 + 1.15, -depth + 0.01); g.add(recess);
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x3e4b5a, roughness: 0.55, metalness: 0.5, map: grime('#ffffff', 0.3) });
  const doorL = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.72, 2.15, 0.06), doorMat));
  doorL.position.set(-0.37, 0.34 + 1.08, -depth + 0.05); g.add(doorL);
  const doorR = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.72, 2.15, 0.06), doorMat));
  doorR.position.set(0.37, 0.34 + 1.08, -depth + 0.05); g.add(doorR);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 6), new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.9, roughness: 0.3 }));
  handle.position.set(0.1, 1.4, -depth + 0.11); g.add(handle);
  const intercom = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.04), new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.7, roughness: 0.4 }));
  intercom.position.set(0.55, 1.5, -depth + 0.1); g.add(intercom);
  // canopy
  const canopy = shadowed(new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 1.5), new THREE.MeshStandardMaterial({ color: 0x8f8f8c, roughness: 0.8 })));
  canopy.position.set(0, 2.75, 0.75); g.add(canopy);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.2, 0.06), new THREE.MeshStandardMaterial({ color: 0x5d6e7a, roughness: 0.6, metalness: 0.4 }));
  edge.position.set(0, 2.7, 1.5); g.add(edge);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe4b0, emissiveIntensity: 0.4 }));
  lamp.position.set(0, 2.55, 0.25); lamp.scale.y = 0.6; g.add(lamp);
  // boards
  const nb = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.56), new THREE.MeshStandardMaterial({ map: noticeBoard(), roughness: 0.9 }));
  nb.position.set(-1.25, 1.5, 0.03); g.add(nb);
  if (brick !== 'cream') {
    const yb = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), new THREE.MeshStandardMaterial({ map: yellowBoard(), roughness: 0.7 }));
    yb.position.set(1.15, 1.45, 0.03); g.add(yb);
  }
  // yellow handrails
  const railMat = new THREE.MeshStandardMaterial({ color: 0xe6b520, roughness: 0.45, metalness: 0.4 });
  for (const sx of [-1.15, 1.15]) {
    const pts = [V(sx, 0.34, 0.0), V(sx, 1.25, 0.05), V(sx, 1.25, 0.55), V(sx, 0.9, 1.25), V(sx, 0.0, 1.3)];
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
    const tube = shadowed(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.025, 6), railMat));
    g.add(tube);
  }
}

// ---------- Blender-modelled props (tools/make_props.py) ----------
const MODELS = {};
export async function loadPropModels() {
  const loader = new GLTFLoader();
  const [bench, moto] = await Promise.all(['bench', 'moto'].map((n) => loader.loadAsync(`models/${n}.glb`)));
  MODELS.bench = bench.scene; MODELS.moto = moto.scene;
}

// Swap the exported placeholder materials for the game's own (textured / physically based) ones.
const PROP_MATS = {};
function propMaterial(name) {
  if (PROP_MATS[name]) return PROP_MATS[name];
  const base = name.replace(/\.\d+$/, '');
  const M = {
    Concrete: () => pbr('concrete_wall_003', 1.4, 1.4, { color: 0xeae7e0, metalness: 0, bright: 1.1 }),
    Wood: () => pbr('old_planks_02', 1, 1, { color: 0x9a6048, metalness: 0 }),
    Metal: () => new THREE.MeshStandardMaterial({ color: 0x8d9094, metalness: 0.85, roughness: 0.35 }),
    Paint: () => new THREE.MeshPhysicalMaterial({ color: 0xf2850e, roughness: 0.32, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06 }),
    Chrome: () => new THREE.MeshStandardMaterial({ color: 0xe6e6e6, metalness: 1, roughness: 0.1 }),
    Rubber: () => new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 }),
    Black: () => new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.5, metalness: 0.3 }),
    Leather: () => new THREE.MeshPhysicalMaterial({ color: 0x111113, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
    Glass: () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.04, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }),
    Amber: () => new THREE.MeshStandardMaterial({ color: 0xff9a1e, emissive: 0x552000, roughness: 0.2 }),
    Red: () => new THREE.MeshStandardMaterial({ color: 0xb01010, emissive: 0x300000, roughness: 0.2 }),
  }[base];
  PROP_MATS[name] = M ? M() : new THREE.MeshStandardMaterial({ color: 0x888888 });
  return PROP_MATS[name];
}

function placeModel(scene, key, x, z, rot) {
  const g = MODELS[key].clone(true);
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.material = propMaterial(o.material.name || 'Metal');
    o.castShadow = o.material.transparent !== true;
    o.receiveShadow = true;
  });
  g.position.set(x, 0, z); g.rotation.y = rot;
  scene.add(g);
  return g;
}

// Bench: cast-concrete arch legs + four wooden slats (no backrest), long axis along local x
export function bench(scene, col, x, z, rot = 0) {
  const g = placeModel(scene, 'bench', x, z, rot);
  col.box(x, z, 1.03, 0.24, 0, 0.45, -rot, 'bench');
  return g;
}

// ---------- Low painted tube fences ----------
// style: 'zigzag' (green playground), 'bars' (blue), 'cross' (white rusty)
export function fence(scene, col, pts, { color = 0x3fa34d, height = 0.6, style = 'zigzag', postEvery = 2.2 } = {}) {
  const geos = [];
  const r = 0.018;
  const tube = (a, b, rr = r) => {
    const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
    const g = new THREE.CylinderGeometry(rr, rr, len, 6, 1, true);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
    g.translate(a.x, a.y, a.z);
    geos.push(g);
  };
  for (let i = 0; i < pts.length - 1; i++) {
    const A = V(pts[i][0], 0, pts[i][1]), B = V(pts[i + 1][0], 0, pts[i + 1][1]);
    const segLen = A.distanceTo(B);
    const n = Math.max(1, Math.round(segLen / postEvery));
    for (let k = 0; k < n; k++) {
      const a = A.clone().lerp(B, k / n), b = A.clone().lerp(B, (k + 1) / n);
      const top = (p) => p.clone().setY(height), low = (p) => p.clone().setY(0.12);
      tube(a.clone().setY(0), top(a), r * 1.4);
      tube(top(a), top(b));
      tube(low(a), low(b));
      if (style === 'zigzag') {
        const m1 = a.clone().lerp(b, 0.5);
        tube(low(a), top(m1)); tube(top(m1), low(b));
        tube(low(m1), top(m1));
      } else if (style === 'bars') {
        const nb = Math.max(2, Math.round(a.distanceTo(b) / 0.3));
        for (let j = 1; j < nb; j++) { const p = a.clone().lerp(b, j / nb); tube(low(p), top(p), r * 0.8); }
      } else {
        tube(low(a), top(b)); tube(top(a), low(b));
      }
    }
    tube(B.clone().setY(0), B.clone().setY(height), r * 1.4);
    const mid = A.clone().lerp(B, 0.5);
    col.box(mid.x, mid.z, segLen / 2, 0.04, 0, height + 0.02, Math.atan2(B.z - A.z, B.x - A.x), 'fence');
  }
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.35, map: grime('#ffffff', style === 'cross' ? 0.6 : 0.3) });
  const m = shadowed(new THREE.Mesh(mergeGeometries(geos), mat));
  scene.add(m);
  return m;
}

// Tall corrugated metal fence (garages side)
export function metalFence(scene, col, x0, z0, x1, z1, h = 2.2) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const geo = new THREE.PlaneGeometry(len, h, Math.round(len * 10), 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * Math.PI * 10) * 0.025);
  geo.computeVertexNormals();
  const m = shadowed(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x5a3a33, roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide, map: grime('#ffffff', 0.35) })));
  m.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  scene.add(m);
  col.box((x0 + x1) / 2, (z0 + z1) / 2, len / 2, 0.06, 0, h, Math.atan2(z1 - z0, x1 - x0), 'wall');
}

// ---------- Vintage motorcycle with sidecar (generic, orange) ----------
// Local +x is forward, sidecar on the right (+z). Returns the sidecar seat point.
export function motorcycle(scene, col, x, z, rot = 0) {
  const g = placeModel(scene, 'moto', x, z, rot);
  const c = Math.cos(rot), s = Math.sin(rot);
  const W = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  const SZ = 0.95;
  const [bx, bz] = W(0.0, 0);
  col.box(bx, bz, 1.0, 0.2, 0, 1.1, -rot, 'moto');
  const [sx, szw] = W(-0.05, SZ);
  col.box(sx, szw, 0.85, 0.36, 0, 0.93, -rot, 'sidecar');
  const [kx, kz] = W(-0.05, SZ);
  return { group: g, seatPos: new THREE.Vector3(kx, 0.925, kz) };
}

// ---------- Playground ----------
export function sandbox(scene, col, x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const cols = [0x3a8f4a, 0xe8c33a, 0xd34a3a, 0x3d78c8];
  const W = 2.6;
  for (let i = 0; i < 4; i++) {
    const b = shadowed(new THREE.Mesh(new THREE.BoxGeometry(W, 0.3, 0.08), paint(cols[i], 0.7, 0)));
    const a = (i * Math.PI) / 2;
    b.position.set(Math.sin(a) * W / 2, 0.15, Math.cos(a) * W / 2); b.rotation.y = a;
    g.add(b);
    const seat = shadowed(new THREE.Mesh(new THREE.BoxGeometry(W, 0.04, 0.2), paint(0x9a6a4a, 0.8, 0)));
    seat.position.set(Math.sin(a) * (W / 2 - 0.08), 0.31, Math.cos(a) * (W / 2 - 0.08)); seat.rotation.y = a;
    g.add(seat);
    col.box(x + Math.sin(a) * W / 2, z + Math.cos(a) * W / 2, W / 2, 0.06, 0, 0.32, -a, 'sandbox');
  }
  const sand = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.12, W - 0.1), pbr('forest_ground_04', 1, 1, { color: 0xd8c39a, metalness: 0 }));
  sand.position.y = 0.06; sand.receiveShadow = true; g.add(sand);
  col.box(x, z, W / 2 - 0.1, W / 2 - 0.1, 0, 0.12, 0, 'sand');
  // painted mushroom shade
  const post = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.1, 10), paint(0xeeeeee, 0.6, 0)));
  post.position.set(0.6, 1.05, -0.6); g.add(post);
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const cx = c.getContext('2d'); cx.fillStyle = '#c8282a'; cx.fillRect(0, 0, 256, 256);
  cx.fillStyle = '#f5f0e6';
  for (let i = 0; i < 26; i++) { cx.beginPath(); cx.arc(Math.random() * 256, Math.random() * 200, 6 + Math.random() * 12, 0, 7); cx.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const cap = shadowed(new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.6, 24, 1, true), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, side: THREE.DoubleSide })));
  cap.position.set(0.6, 2.25, -0.6); g.add(cap);
  scene.add(g);
  col.cyl(x + 0.6, z - 0.6, 0.08, 0, 2, 'post');
  return { sandTop: 0.12 };
}

export function seesaw(scene, col, x, z, rot = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const red = paint(0xc8322c, 0.5, 0.3), blue = paint(0x2f5fa8, 0.5, 0.2);
  for (const sz of [-0.25, 0.25]) {
    const a = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.75, 8), red));
    a.position.set(-0.2, 0.33, sz); a.rotation.z = -0.55; g.add(a);
    const b = a.clone(); b.position.x = 0.2; b.rotation.z = 0.55; g.add(b);
  }
  const beam = new THREE.Group(); beam.position.y = 0.62; beam.rotation.z = 0.18; g.add(beam);
  const bm = shadowed(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 0.2), blue)); beam.add(bm);
  for (const sx of [-1.6, 1.6]) {
    const seat = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 0.3), paint(0xe2b630, 0.6, 0)));
    seat.position.set(sx, 0.06, 0); beam.add(seat);
    const h = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 6, 12, Math.PI), red));
    h.position.set(sx + 0.3 * Math.sign(-sx), 0.12, 0); beam.add(h);
  }
  scene.add(g);
  col.box(x, z, 0.3, 0.3, 0, 0.6, -rot, 'seesaw');
  return beam;
}

export function carousel(scene, col, x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const disk = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.06, 32), paint(0x2f6fc0, 0.5, 0.3)));
  disk.position.y = 0.3; g.add(disk);
  const axle = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8), paint(0x999999, 0.4, 0.8)));
  axle.position.y = 0.5; g.add(axle);
  const yellow = paint(0xf0c22e, 0.5, 0.3);
  const ring = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.025, 6, 32), yellow));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.95; g.add(ring);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const sp = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.65, 6), yellow));
    sp.position.set(Math.cos(a) * 0.75, 0.63, Math.sin(a) * 0.75); g.add(sp);
    const arm = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.75, 6), yellow));
    arm.position.set(Math.cos(a) * 0.37, 0.95, Math.sin(a) * 0.37); arm.rotation.z = Math.PI / 2; arm.rotation.y = -a;
    g.add(arm);
  }
  scene.add(g);
  col.cyl(x, z, 1.0, 0, 0.33, 'carousel');
  col.cyl(x, z, 0.08, 0.33, 1.0, 'axle');
  return g;
}

export function swing(scene, col, x, z, rot = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const green = paint(0x3c9a48, 0.5, 0.3), red = paint(0xc8322c, 0.5, 0.3), yellow = paint(0xe8bf2e, 0.5, 0.3);
  for (const sx of [-1.1, 1.1]) for (const sz of [-1, 1]) {
    const leg = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.45, 8), sx < 0 ? green : red));
    leg.position.set(sx, 1.15, sz * 0.38); leg.rotation.x = sz * 0.33; g.add(leg);
  }
  const bar = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 8), yellow));
  bar.rotation.z = Math.PI / 2; bar.position.y = 2.3; g.add(bar);
  const pivot = new THREE.Group(); pivot.position.y = 2.28; g.add(pivot);
  for (const sx of [-0.25, 0.25]) {
    const ch = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.85, 4), paint(0x888888, 0.4, 0.9));
    ch.position.set(sx, -0.92, 0); pivot.add(ch);
  }
  const seat = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.05, 0.25), red));
  seat.position.y = -1.85; pivot.add(seat);
  scene.add(g);
  for (const sx of [-1.1, 1.1]) {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const sz of [-0.75, 0.75]) col.cyl(x + sx * c + sz * s, z - sx * s + sz * c, 0.05, 0, 2, 'swingleg');
  }
  return pivot;
}

export function lampPost(scene, col, x, z, rot = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot;
  const conc = new THREE.MeshStandardMaterial({ color: 0xbdb9b0, roughness: 0.9, map: grime('#ffffff', 0.25) });
  const pole = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.15, 8, 8), conc));
  pole.position.y = 4; g.add(pole);
  const arm = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 6), paint(0x666666, 0.5, 0.6)));
  arm.rotation.z = Math.PI / 2 - 0.2; arm.position.set(0.65, 7.9, 0); g.add(arm);
  const head = shadowed(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.22), paint(0x555555, 0.4, 0.6)));
  head.position.set(1.35, 8.0, 0); g.add(head);
  scene.add(g);
  col.cyl(x, z, 0.16, 0, 8, 'pole');
}

export function tyrePlanter(scene, col, x, z, color = 0x3d6fa8) {
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const t = shadowed(new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.13, 12, 28), new THREE.MeshStandardMaterial({ color, roughness: 0.7, map: grime('#ffffff', 0.5) })));
  t.rotation.x = Math.PI / 2; t.position.y = 0.13; t.scale.z = 1.25; g.add(t);
  const soil = new THREE.Mesh(new THREE.CircleGeometry(0.36, 20), pbr('forest_ground_04', 0.4, 0.4, { metalness: 0 }));
  soil.rotation.x = -Math.PI / 2; soil.position.y = 0.2; g.add(soil);
  scene.add(g);
  col.cyl(x, z, 0.5, 0, 0.27, 'tyre');
}

export function trashBin(scene, col, x, z) {
  const m = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.7, 14, 1, true), paint(0x3b6a3f, 0.6, 0.5)));
  m.position.set(x, 0.35, z); scene.add(m);
  col.cyl(x, z, 0.25, 0, 0.7, 'bin');
}

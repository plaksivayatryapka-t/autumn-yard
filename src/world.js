import * as THREE from 'three';
import { Colliders } from './colliders.js';
import { pbr } from './textures.js';
import { Vegetation } from './vegetation.js';
import {
  WindowBatch, building, bench, fence, metalFence, motorcycle, sandbox, seesaw, carousel, swing, lampPost, tyrePlanter, trashBin,
} from './props.js';

// Layout follows the satellite view: a long courtyard running north (-z) to south (+z)
// between a cream silicate-brick block (west, entrances facing east) and a red-brick
// block (east, entrances facing west). A long building closes the north end.
// x = east, z = south, 1 unit = 1 m.

const rnd = (a, b) => a + Math.random() * (b - a);

export const L = {
  cream: { x0: -28.7, x1: -16.7, z0: -24, z1: 14, ents: [-14, 2] },
  red: { x0: 17.3, x1: 29.3, z0: -17, z1: 24, ents: [-6, 12] },
  drive: { x0: -8.3, x1: -3.3 },
  walk: { x0: 13.6, x1: 17.3 },
  bounds: { minX: -16.25, maxX: 16.95, minZ: -23.9, maxZ: 28.2 },
};

function groundPlane(scene, mat, x0, x1, z0, z1, y, order) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  // world-space UVs: 1 texture tile per 3 m
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + (x0 + x1) / 2) / 3, (p.getZ(i) + (z0 + z1) / 2) / 3);
  const m = new THREE.Mesh(g, mat);
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  m.receiveShadow = true;
  m.renderOrder = order;
  scene.add(m);
  return m;
}

function layered(mat, offset) {
  const m = mat.clone();
  m.polygonOffset = true; m.polygonOffsetFactor = -offset; m.polygonOffsetUnits = -offset * 4;
  return m;
}

export function buildWorld(scene) {
  const col = new Colliders();
  col.bounds = { ...L.bounds };
  const windows = new WindowBatch();
  const blockers = [];
  const veg = new Vegetation(scene);

  // ---------- ground ----------
  const dirt = pbr('leaves_forest_ground', 1, 1, { metalness: 0, color: 0xe8d8b8 });
  const soil = layered(pbr('forest_ground_04', 1, 1, { metalness: 0, color: 0xb0a090 }), 1);
  const grass = layered(pbr('leafy_grass', 1, 1, { metalness: 0, color: 0xe6e0a0 }), 1);
  const asphalt = layered(pbr('asphalt_02', 1, 1, { metalness: 0, color: 0xb5b2ad }), 2);
  const conc = pbr('concrete_floor_worn_001', 1, 1, { metalness: 0, color: 0xc9c5bd });

  groundPlane(scene, dirt, -120, 120, -120, 120, 0, 0);
  const { cream, red, drive, walk } = L;
  // front gardens of the cream block (between entrance paths)
  const gx0 = cream.x1, gx1 = drive.x0;
  const gardenZ = [[cream.z0, cream.ents[0] - 1.15], [cream.ents[0] + 1.15, cream.ents[1] - 1.15], [cream.ents[1] + 1.15, cream.z1 + 6]];
  groundPlane(scene, grass, gx0, gx1, gardenZ[0][0] - 1, gardenZ[0][1], 0.004, 1);
  groundPlane(scene, soil, gx0, gx1, gardenZ[1][0], gardenZ[1][1], 0.004, 1);
  groundPlane(scene, soil, gx0, gx1, gardenZ[2][0], gardenZ[2][1], 0.004, 1);
  // south lawn
  groundPlane(scene, grass, drive.x1, walk.x0, 14, 40, 0.004, 1);
  // asphalt: driveway, entrance paths, red-block walkway, cross path, south path
  groundPlane(scene, asphalt, drive.x0, drive.x1, -40, 40, 0.008, 2);
  for (const e of cream.ents) groundPlane(scene, asphalt, cream.x1, drive.x0, e - 1.15, e + 1.15, 0.008, 2);
  groundPlane(scene, asphalt, walk.x0, walk.x1, -40, 40, 0.008, 2);
  groundPlane(scene, asphalt, drive.x1, walk.x0, -13.0, -11.2, 0.008, 2);
  groundPlane(scene, asphalt, 2.0, 4.0, 13.3, 40, 0.008, 2);
  groundPlane(scene, asphalt, -40, 40, 29.0, 34, 0.008, 2); // street beyond the south fence

  // curbs (visual; low enough to step over)
  const curb = (x, z, w, d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), conc);
    m.position.set(x, 0.06, z); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  };
  const curbLine = (x, zs, ze, gaps) => {
    let z = zs;
    const cuts = [...gaps].sort((a, b) => a[0] - b[0]);
    for (const [g0, g1] of cuts) { if (g0 > z) curb(x, (z + g0) / 2, 0.14, g0 - z); z = Math.max(z, g1); }
    if (ze > z) curb(x, (z + ze) / 2, 0.14, ze - z);
  };
  curbLine(drive.x0, -30, 32, cream.ents.map((e) => [e - 1.15, e + 1.15]));
  curbLine(drive.x1, -30, 32, [[-13, -11.2], [14.5, 16.5]]);
  curbLine(walk.x0, -30, 32, [[-13, -11.2]]);

  // ---------- buildings ----------
  const b1 = building(scene, col, windows, {
    x0: cream.x0, x1: cream.x1, z0: cream.z0, z1: cream.z1, brick: 'cream',
    faces: [{ side: 'e', entrances: cream.ents.map((e) => e - (cream.z0 + cream.z1) / 2), balconies: [[-3, 2], [3.2, 3], [12.5, 1], [-15.5, 3]] }, { side: 's' }, { side: 'n' }],
  });
  const b2 = building(scene, col, windows, {
    x0: red.x0, x1: red.x1, z0: red.z0, z1: red.z1, brick: 'red',
    faces: [{ side: 'w', entrances: red.ents.map((e) => e - (red.z0 + red.z1) / 2) }, { side: 'n' }, { side: 's' }],
  });
  building(scene, col, windows, { x0: -30, x1: 40, z0: -38, z1: -24.6, brick: 'cream', faces: [{ side: 's', balconies: [[-10, 2], [6, 3], [20, 1]] }] });
  building(scene, col, windows, { x0: -26, x1: 14, z0: 42, z1: 54, brick: 'cream', floors: 3, faces: [{ side: 'n' }] });
  building(scene, col, windows, { x0: 34, x1: 46, z0: 28, z1: 60, brick: 'red', faces: [{ side: 'w' }] });
  windows.build(scene);
  scene.traverse((o) => { if (o.isMesh && o.geometry.type === 'BoxGeometry' && o.position.y > 3) blockers.push(o); });
  void b1; void b2;

  // ---------- fences ----------
  const blue = 0x3f74b8, white = 0xe8e6dc, green = 0x3f9a4a;
  // garden fences along the driveway (with a gap in the middle garden)
  fence(scene, col, [[drive.x0 - 0.3, gardenZ[0][0]], [drive.x0 - 0.3, gardenZ[0][1] - 0.35]], { color: green, height: 0.55, style: 'zigzag' });
  fence(scene, col, [[drive.x0 - 0.3, gardenZ[1][0] + 0.35], [drive.x0 - 0.3, -7.2]], { color: white, height: 0.5, style: 'cross' });
  fence(scene, col, [[drive.x0 - 0.3, -5.6], [drive.x0 - 0.3, gardenZ[1][1] - 0.35]], { color: white, height: 0.5, style: 'cross' });
  fence(scene, col, [[drive.x0 - 0.3, gardenZ[2][0] + 0.35], [drive.x0 - 0.3, gardenZ[2][1] - 3]], { color: blue, height: 0.5, style: 'bars' });
  // fences beside each entrance path; benches sit between path and fence
  const benches = [];
  for (const e of cream.ents) {
    fence(scene, col, [[cream.x1 + 1.3, e - 1.75], [drive.x0 - 0.3, e - 1.75]], { color: blue, height: 0.5, style: 'bars', postEvery: 1.8 });
    fence(scene, col, [[cream.x1 + 1.3, e + 1.75], [drive.x0 - 0.3, e + 1.75]], { color: white, height: 0.5, style: 'cross', postEvery: 1.8 });
    benches.push(bench(scene, col, -12.6, e - 1.42, 0));
    benches.push(bench(scene, col, -11.0, e + 1.42, 0));
  }
  // east side of driveway
  fence(scene, col, [[drive.x1 + 0.35, -26], [drive.x1 + 0.35, -13.3]], { color: green, height: 0.62 });
  fence(scene, col, [[drive.x1 + 0.35, -10.9], [drive.x1 + 0.35, 14.2]], { color: green, height: 0.62 });
  fence(scene, col, [[drive.x1 + 0.35, 16.8], [drive.x1 + 0.35, 28.6]], { color: green, height: 0.62 });
  // playground enclosure
  fence(scene, col, [[-2.9, -9.3], [4.0, -9.3]], { color: green, height: 0.62 });
  fence(scene, col, [[5.6, -9.3], [13.0, -9.3], [13.0, 5.8]], { color: green, height: 0.62 });
  fence(scene, col, [[13.0, 7.6], [13.0, 13.3], [4.2, 13.3]], { color: green, height: 0.62 });
  fence(scene, col, [[1.8, 13.3], [-2.9, 13.3]], { color: green, height: 0.62 });
  // south boundary and the garages' metal fence beyond the north-east corner
  fence(scene, col, [[-16.7, 28.6], [1.8, 28.6]], { color: green, height: 0.62 });
  fence(scene, col, [[4.2, 28.6], [17.3, 28.6]], { color: green, height: 0.62 });
  metalFence(scene, col, 13.2, -24.5, 13.2, -17.5, 2.2);

  // ---------- playground ----------
  sandbox(scene, col, 2.5, -3);
  const seesawBeam = seesaw(scene, col, 8.5, -5.5, 0);
  carousel(scene, col, 6.2, 3.0);
  const swingPivot = swing(scene, col, 9.5, 8.5, 0);
  benches.push(bench(scene, col, 0.0, 7.0, Math.PI / 2));
  benches.push(bench(scene, col, 11.6, 0.5, Math.PI / 2));
  lampPost(scene, col, drive.x1 + 0.2, -19, Math.PI);
  lampPost(scene, col, drive.x1 + 0.2, 4.5, Math.PI);
  lampPost(scene, col, walk.x0 - 0.2, -14, 0);
  lampPost(scene, col, walk.x0 - 0.2, 20, 0);
  trashBin(scene, col, walk.x0 + 0.35, -10.4);
  trashBin(scene, col, -8.9, -9.2);
  tyrePlanter(scene, col, -10.3, -11.4, 0x3d6fa8);
  tyrePlanter(scene, col, -9.7, 4.6, 0xe0c23a);
  // motorcycle with sidecar parked on the walkway in front of the red block
  const moto = motorcycle(scene, col, 15.7, 2.0, -Math.PI / 2);

  // ---------- vegetation ----------
  const tree = (fn, ...a) => veg[fn](...a);
  // front gardens
  tree('birch', -11.2, -20, 14, { collider: col });
  tree('birch', -13.2, -6.6, 13, { collider: col });
  tree('birch', -11.6, 8.2, 14.5, { collider: col, green: true });
  tree('birch', -14.6, 11.6, 12, { collider: col });
  for (const [x, z, h] of [[-15.3, -21.5, 3.4], [-15.1, -9.4, 3.1], [-15.2, -4.4, 3.6], [-15.0, 6.2, 3.3], [-15.3, 11.0, 3.0], [-10.6, -4.3, 2.8], [-9.6, -18.4, 2.4]]) {
    tree('bush', x, z, h, 'lilac', { collider: col });
  }
  tree('bush', -9.4, 9.8, 1.8, 'shrub', { collider: col });
  tree('bush', -14.4, -1.0, 1.6, 'shrub', { collider: col });
  // north strip
  tree('birch', 0.8, -20.2, 15, { collider: col });
  tree('birch', 7.2, -21.8, 13, { collider: col });
  tree('birch', 11.4, -16.8, 14, { collider: col, green: true });
  tree('birch', -1.6, -15.2, 12.5, { collider: col });
  const maple = tree('maple', 5.0, -15.4, 9.5, { collider: col });
  // playground corners
  tree('birch', -1.8, -6.5, 13, { collider: col });
  tree('birch', 12.0, -7.0, 14, { collider: col });
  tree('birch', -1.9, 11.2, 12.5, { collider: col, green: true });
  tree('birch', 12.0, 11.6, 13.5, { collider: col });
  // south lawn
  tree('birch', -0.2, 18.2, 14, { collider: col });
  tree('birch', 8.4, 19.8, 13, { collider: col });
  tree('birch', 12.0, 26.0, 15, { collider: col });
  tree('birch', -1.2, 25.0, 12, { collider: col, green: true });
  tree('birch', 6.6, 26.6, 13, { collider: col });
  tree('bush', 10.2, 16.4, 2.6, 'lilac', { collider: col });
  tree('bush', -0.8, 21.6, 1.8, 'shrub', { collider: col });
  // backdrop beyond the fences
  for (const [x, z] of [[-12, 33], [-4, 36], [8, 35], [16, 32.5], [24, 34], [-20, 36], [30, -20], [-8, -42], [10, -42], [24, -40], [-30, 20], [-34, -4], [36, 0], [36, 18]]) {
    tree('birch', x, z, rnd(12, 16));
  }

  // flowerbeds: daylilies + hostas + tufts in the front gardens
  for (const e of cream.ents) {
    for (let x = -15.0; x < -9.0; x += rnd(0.7, 1.1)) {
      veg.daylily(x, e - 2.15 - rnd(0, 0.5), rnd(0.8, 1.2));
      veg.daylily(x + 0.3, e + 2.2 + rnd(0, 0.5), rnd(0.8, 1.2));
    }
  }
  for (let i = 0; i < 50; i++) {
    const zr = gardenZ[(Math.random() * 3) | 0];
    const x = rnd(-15.6, -9.0), z = rnd(zr[0] + 0.9, zr[1] - 0.9);
    if (Math.abs(x + 10.3) < 0.8 && Math.abs(z + 3) < 0.8) continue; // keep nest clear
    if (Math.random() < 0.5) veg.hosta(x, z, rnd(0.8, 1.3)); else veg.daylily(x, z, rnd(0.8, 1.3));
  }
  // grass tufts: gardens, lawns, fence lines, playground edges
  for (let i = 0; i < 1600; i++) {
    let x, z;
    const r = Math.random();
    if (r < 0.3) { x = rnd(-16.2, -8.8); const zr = gardenZ[(Math.random() * 3) | 0]; z = rnd(zr[0], zr[1]); }
    else if (r < 0.55) { x = rnd(-2.8, 13.0); z = rnd(13.6, 28.4); }
    else if (r < 0.75) { x = rnd(-2.8, 13.0); z = rnd(-24, -9.6); }
    else if (r < 0.88) { x = Math.random() < 0.5 ? rnd(-2.9, -1.2) : rnd(11.4, 12.9); z = rnd(-9, 13); }
    else { x = rnd(-2.8, 12.8); z = Math.random() < 0.5 ? rnd(-9.2, -8.2) : rnd(12.2, 13.2); }
    veg.tuft(x, z, rnd(0.5, 1.1));
  }
  veg.build();

  // ---------- gameplay anchors ----------
  const spawn = new THREE.Vector3(cream.x1 + 0.35, 0.34, cream.ents[0]);
  const nestPos = new THREE.Vector3(-10.3, 0, -3.0);
  const kitten = moto.seatPos;
  const leafSpots = [
    { p: new THREE.Vector3(-12.2, 0.0, cream.ents[0] + 0.3) }, // on the entrance path
    { p: new THREE.Vector3(-12.6, 0.46, cream.ents[0] - 1.42) }, // on a bench
    { p: new THREE.Vector3(2.0, 0.12, -2.4) }, // in the sandbox
    { p: new THREE.Vector3(6.6, 0.33, 3.3) }, // on the carousel
    { p: null, kitten: true }, // on the kitten's head
    { p: new THREE.Vector3(9.5, 0.0, 8.9) }, // under the swing
    { p: new THREE.Vector3(8.7, 0.0, 22.0) }, // south lawn
    { p: new THREE.Vector3(3.4, 0.0, -22.6) }, // north strip, by the maple
  ];
  const appleSpots = [
    new THREE.Vector3(-10.2, 0, -21.6),
    new THREE.Vector3(11.0, 0, 24.2),
    new THREE.Vector3(0.65, 0, 7.6),
  ];
  const napSpot = new THREE.Vector3(-12.6, 0.46, cream.ents[1] - 1.42);

  // density of fallen leaves: more under crowns, less on asphalt, none inside walls
  const crowns = veg.crowns;
  const density = (x, z) => {
    let d = 0.22;
    for (const c of crowns) {
      if (c.kind === 'lilac' || c.kind === 'shrub') continue;
      const dd = Math.hypot(x - c.x, z - c.z);
      if (dd < c.r * 1.4) d += 0.5 * (1 - dd / (c.r * 1.4));
    }
    const onAsphalt = (x > drive.x0 && x < drive.x1) || (x > walk.x0 && x < walk.x1) || cream.ents.some((e) => x < drive.x0 && Math.abs(z - e) < 1.15);
    if (onAsphalt) d *= 0.35;
    // drifts along curbs/fences
    if (Math.abs(x - drive.x0) < 0.25 || Math.abs(x - drive.x1) < 0.3 || Math.abs(x - walk.x0) < 0.25) d += 0.5;
    if (x < cream.x1 + 0.05 || x > red.x0 - 0.05) d = 0;
    return Math.min(1, d);
  };

  return {
    col, blockers, veg, crowns, density, spawn, spawnYaw: Math.PI / 2, nestPos, kitten, leafSpots, appleSpots, napSpot,
    seesawBeam, swingPivot, maple, benches,
    area: { minX: -16.6, maxX: 17.2, minZ: -24.3, maxZ: 29.5 },
  };
}

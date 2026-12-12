import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const cache = new Map();

// Poly Haven PBR set: diff (sRGB), nor (GL), arm (AO/rough/metal)
export function pbr(name, repeatX = 1, repeatY = repeatX, opts = {}) {
  const key = `${name}|${repeatX}|${repeatY}|${opts.color}|${opts.sat}|${opts.bright}|${opts.lift}`;
  if (cache.has(key)) return cache.get(key);
  const load = (file, srgb) => {
    const t = loader.load(`tex/${name}/${file}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const arm = load('arm', false);
  const mat = new THREE.MeshStandardMaterial({
    map: load('diff', true),
    normalMap: load('nor', false),
    aoMap: arm,
    roughnessMap: arm,
    metalnessMap: arm,
    roughness: 1,
    metalness: opts.metalness ?? 1, // arm.b drives it; most sets are 0 there
    color: opts.color ?? 0xffffff,
    ...(opts.extra || {}),
  });
  if (opts.normalScale) mat.normalScale.set(opts.normalScale, opts.normalScale);
  if (opts.sat !== undefined || opts.bright !== undefined || opts.lift) {
    const sat = (opts.sat ?? 1).toFixed(3), br = (opts.bright ?? 1).toFixed(3);
    const lc = new THREE.Color(opts.lift ? opts.lift[0] : 0), la = (opts.lift ? opts.lift[1] : 0).toFixed(3);
    const lv = `vec3(${lc.r.toFixed(4)}, ${lc.g.toFixed(4)}, ${lc.b.toFixed(4)})`;
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), diffuseColor.rgb, ${sat}) * ${br};
        diffuseColor.rgb = mix(diffuseColor.rgb, ${lv}, ${la} * (1.0 - smoothstep(0.0, 0.25, dot(diffuseColor.rgb, vec3(0.333)))));`);
    };
    mat.customProgramCacheKey = () => `pbr-${sat}-${br}-${lv}-${la}`;
  }
  cache.set(key, mat);
  return mat;
}

// Box UVs in world units so textures tile at a constant scale on any box size.
export function worldUVBox(w, h, d, scale = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    let u, v;
    if (nx > 0.5) { u = z; v = y; } else if (ny > 0.5) { u = x; v = z; } else { u = x; v = y; }
    uv.setXY(i, u / scale, v / scale);
  }
  return g;
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

const rnd = (a, b) => a + Math.random() * (b - a);

// Birch bark: off-white with dark horizontal lenticels and black patches.
export function birchBark() {
  const [c, g] = canvas(256, 512);
  g.fillStyle = '#e9e5da'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(${rnd(150, 200)|0},${rnd(140, 190)|0},${rnd(120, 170)|0},${rnd(0.05, 0.2)})`;
    g.fillRect(rnd(0, 256), rnd(0, 512), rnd(2, 20), rnd(1, 3));
  }
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(30,28,26,${rnd(0.5, 0.95)})`;
    const x = rnd(0, 256), y = rnd(0, 512), w = rnd(6, 40), h = rnd(1.5, 4);
    g.beginPath(); g.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x - 256, y, w / 2, h / 2, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 14; i++) {
    g.fillStyle = `rgba(25,24,22,${rnd(0.6, 0.9)})`;
    const x = rnd(0, 256), y = rnd(0, 512);
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) g.lineTo(x + rnd(-30, 30), y + rnd(-14, 14));
    g.closePath(); g.fill();
  }
  return tex(c, true, true);
}

export function darkBark() {
  const [c, g] = canvas(256, 512);
  g.fillStyle = '#4a3f35'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 260; i++) {
    g.strokeStyle = `rgba(${rnd(20, 40)|0},${rnd(18, 32)|0},${rnd(14, 26)|0},${rnd(0.4, 0.9)})`;
    g.lineWidth = rnd(1, 5);
    const x = rnd(0, 256);
    g.beginPath(); g.moveTo(x, rnd(0, 512));
    g.lineTo(x + rnd(-8, 8), rnd(0, 512)); g.stroke();
  }
  return tex(c, true, true);
}

// Leaf cluster card: many small leaves on transparent background.
// kind: 'birch' | 'lilac' | 'maple' | 'shrub'
export function leafCluster(kind, palette) {
  const [c, g] = canvas(256);
  const n = kind === 'lilac' ? 34 : kind === 'maple' ? 22 : 110;
  // twigs
  g.strokeStyle = 'rgba(70,55,40,0.9)'; g.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    g.beginPath(); g.moveTo(128, 250);
    g.quadraticCurveTo(rnd(60, 200), rnd(120, 200), rnd(20, 236), rnd(20, 140)); g.stroke();
  }
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 105;
    const x = 128 + Math.cos(a) * r, y = 120 + Math.sin(a) * r * 0.95;
    const col = palette[(Math.random() * palette.length) | 0];
    const s = kind === 'lilac' ? rnd(16, 24) : kind === 'maple' ? rnd(22, 34) : rnd(12, 19);
    g.save(); g.translate(x, y); g.rotate(rnd(0, Math.PI * 2));
    const shade = rnd(0.75, 1.1);
    g.fillStyle = shadeHex(col, shade);
    if (kind === 'maple') drawMaple(g, s); else drawOvalLeaf(g, s, kind === 'lilac' ? 0.75 : 0.62);
    g.strokeStyle = shadeHex(col, shade * 0.7); g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(0, s * 0.9); g.lineTo(0, -s * 0.9); g.stroke();
    g.restore();
  }
  const t = tex(c);
  t.premultiplyAlpha = false;
  return t;
}

// Weeping birch foliage: several thin twigs hanging from the top edge with small leaves.
// Tall card (1:2); top of the texture is where it hangs from.
export function birchStrands(palette) {
  const [c, g] = canvas(256, 512);
  const strands = 9;
  for (let k = 0; k < strands; k++) {
    let x = 20 + (k + Math.random() * 0.6) * (216 / strands), y = 0;
    const sway = rnd(-30, 30), len = rnd(330, 500);
    const pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      pts.push([x + Math.sin(t * Math.PI * 0.8) * sway + t * t * rnd(-6, 6), y + t * len]);
    }
    g.strokeStyle = 'rgba(60,45,35,0.95)'; g.lineWidth = 1.6;
    g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke();
    for (let i = 1; i < pts.length; i += 0.5) {
      if (Math.random() < 0.05) continue; // a few already fallen
      const i0 = Math.floor(i), f = i - i0, pa = pts[i0], pb = pts[Math.min(i0 + 1, pts.length - 1)];
      const px = pa[0] + (pb[0] - pa[0]) * f, py = pa[1] + (pb[1] - pa[1]) * f;
      const side = Math.round(i * 2) % 2 ? 1 : -1;
      const col = palette[(Math.random() * palette.length) | 0];
      const s = rnd(11, 17) * (1 - i / pts.length * 0.25);
      g.save(); g.translate(px + side * 4, py + 3); g.rotate(side * rnd(0.35, 0.9) + rnd(-0.2, 0.2));
      g.strokeStyle = 'rgba(70,60,30,0.9)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 5); g.stroke();
      g.translate(0, 5 + s);
      g.fillStyle = shadeHex(col, rnd(0.8, 1.1));
      // birch leaf: triangular-ovate with a pointed tip
      g.beginPath(); g.moveTo(0, s); g.bezierCurveTo(s * 0.75, s * 0.1, s * 0.6, -s * 0.8, 0, -s);
      g.bezierCurveTo(-s * 0.6, -s * 0.8, -s * 0.75, s * 0.1, 0, s); g.fill();
      g.strokeStyle = shadeHex(col, 0.7); g.lineWidth = 0.7;
      g.beginPath(); g.moveTo(0, -s * 0.9); g.lineTo(0, s * 0.9); g.stroke();
      g.restore();
    }
  }
  return tex(c);
}

// Old birch trunks are black and deeply fissured near the ground, fading into white bark.
export function birchBase() {
  const [c, g] = canvas(256, 512);
  g.fillStyle = '#e9e5da'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 900; i++) {
    const y = rnd(0, 512);
    const dens = Math.pow(y / 512, 1.6); // 0 at top, 1 at bottom (texture v flipped: bottom = ground)
    if (Math.random() > dens + 0.05) continue;
    g.fillStyle = `rgba(${rnd(25, 45) | 0},${rnd(22, 40) | 0},${rnd(20, 34) | 0},${rnd(0.7, 1)})`;
    const x = rnd(0, 256), w = rnd(4, 22), h = rnd(20, 90) * (0.4 + dens);
    g.beginPath(); g.ellipse(x, y, w / 2, h / 2, rnd(-0.15, 0.15), 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x - 256, y, w / 2, h / 2, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 80; i++) {
    g.fillStyle = `rgba(30,28,26,${rnd(0.5, 0.9)})`;
    g.beginPath(); g.ellipse(rnd(0, 256), rnd(0, 200), rnd(4, 18), rnd(1.5, 3), 0, 0, Math.PI * 2); g.fill();
  }
  return tex(c, true, true);
}

function drawOvalLeaf(g, s, wf) {
  g.beginPath();
  g.moveTo(0, -s);
  g.bezierCurveTo(s * wf, -s * 0.5, s * wf, s * 0.6, 0, s);
  g.bezierCurveTo(-s * wf, s * 0.6, -s * wf, -s * 0.5, 0, -s);
  g.fill();
}

// 5-lobed maple leaf: lobe tips at fixed angles, notches between, stem at bottom.
function drawMaple(g, s) {
  const deg = Math.PI / 180;
  const tips = [-210, -150, -90, -30, 30].map((a) => a * deg); // left-low .. right-low (y down = -90 is up)
  const len = [0.62, 0.9, 1.0, 0.9, 0.62];
  g.beginPath();
  g.moveTo(0, s * 0.18);
  const startA = 60 * deg; // lower-right notch near stem
  g.lineTo(Math.cos(startA) * s * 0.3, Math.sin(startA) * s * 0.3);
  for (let i = tips.length - 1; i >= 0; i--) {
    const a = tips[i], r = len[i] * s;
    // small side teeth
    g.lineTo(Math.cos(a + 12 * deg) * r * 0.7, Math.sin(a + 12 * deg) * r * 0.7);
    g.lineTo(Math.cos(a + 4 * deg) * r * 0.82, Math.sin(a + 4 * deg) * r * 0.82);
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    g.lineTo(Math.cos(a - 4 * deg) * r * 0.82, Math.sin(a - 4 * deg) * r * 0.82);
    g.lineTo(Math.cos(a - 12 * deg) * r * 0.7, Math.sin(a - 12 * deg) * r * 0.7);
    if (i > 0) {
      const na = a - 30 * deg; // notch between lobes
      g.lineTo(Math.cos(na) * s * 0.36, Math.sin(na) * s * 0.36);
    }
  }
  const endA = 120 * deg;
  g.lineTo(Math.cos(endA) * s * 0.3, Math.sin(endA) * s * 0.3);
  g.closePath(); g.fill();
  g.fillRect(-1.5, 0, 3, s * 0.75); // stem
}

function shadeHex(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `rgb(${Math.min(255, c.r * 255) | 0},${Math.min(255, c.g * 255) | 0},${Math.min(255, c.b * 255) | 0})`;
}

// Atlas of ground leaves 2x2, light grey-ish so instanceColor tints them.
// 0 birch, 1 poplar/round, 2 maple, 3 curled dry
export function groundLeafAtlas() {
  const [c, g] = canvas(512);
  const cells = [[0, 0], [256, 0], [0, 256], [256, 256]];
  cells.forEach(([ox, oy], i) => {
    g.save(); g.translate(ox + 128, oy + 128);
    const s = 100;
    g.fillStyle = '#f2f2f2';
    if (i === 0) {
      // birch: ovate with serrated edge
      g.beginPath();
      for (let k = 0; k <= 40; k++) {
        const t = (k / 40) * Math.PI * 2;
        const rr = (0.62 + 0.38 * Math.cos(t)) * s * (k % 2 ? 0.93 : 1);
        const x = Math.sin(t) * rr * 0.72, y = -Math.cos(t) * rr * 0.98 + 10;
        k ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.fill();
    } else if (i === 1) {
      g.beginPath(); g.ellipse(0, 0, s * 0.72, s * 0.82, 0, 0, Math.PI * 2); g.fill();
    } else if (i === 2) {
      drawMaple(g, s);
    } else {
      g.beginPath(); g.ellipse(0, 0, s * 0.45, s * 0.9, 0.3, 0, Math.PI * 2); g.fill();
    }
    // veins + mottling
    g.strokeStyle = 'rgba(120,110,90,0.55)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, s * 0.95); g.lineTo(0, -s * 0.85); g.stroke();
    g.lineWidth = 1.5;
    for (let k = -4; k <= 4; k++) {
      if (!k) continue;
      g.beginPath(); g.moveTo(0, k * 16); g.lineTo(Math.sign(k) * 55, k * 16 - 30); g.stroke();
      g.beginPath(); g.moveTo(0, k * 16); g.lineTo(-Math.sign(k) * 55, k * 16 - 30); g.stroke();
    }
    g.globalCompositeOperation = 'source-atop';
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(${rnd(90, 160)|0},${rnd(70, 120)|0},40,${rnd(0.05, 0.25)})`;
      g.beginPath(); g.arc(rnd(-90, 90), rnd(-90, 90), rnd(4, 18), 0, Math.PI * 2); g.fill();
    }
    g.restore();
  });
  return tex(c);
}

// Grass tuft card: vertical blades on transparent background.
export function grassCard() {
  const [c, g] = canvas(256);
  for (let i = 0; i < 70; i++) {
    const x = rnd(20, 236), h = rnd(90, 240), lean = rnd(-40, 40);
    const col = Math.random() < 0.55
      ? `rgb(${rnd(110, 160)|0},${rnd(120, 150)|0},${rnd(40, 60)|0})`
      : `rgb(${rnd(170, 210)|0},${rnd(150, 180)|0},${rnd(80, 110)|0})`;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x - 3, 256);
    g.quadraticCurveTo(x + lean * 0.4, 256 - h * 0.6, x + lean, 256 - h);
    g.quadraticCurveTo(x + lean * 0.4 + 2, 256 - h * 0.6, x + 3, 256);
    g.fill();
  }
  return tex(c);
}

// Painted surface noise (for fences, metal, playground paint) — subtle grime.
export function grime(base = '#ffffff', amount = 0.25, size = 256) {
  const [c, g] = canvas(size);
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(${rnd(60, 120)|0},${rnd(50, 90)|0},${rnd(30, 60)|0},${rnd(0, amount)})`;
    g.beginPath(); g.arc(rnd(0, size), rnd(0, size), rnd(1, 10), 0, Math.PI * 2); g.fill();
  }
  return tex(c, true, true);
}

// Simple text/notice paper textures for entrances
export function noticeBoard() {
  const [c, g] = canvas(256, 192);
  g.fillStyle = '#7b6a55'; g.fillRect(0, 0, 256, 192);
  g.fillStyle = '#d9d4c5'; g.fillRect(8, 8, 240, 176);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = ['#ffffff', '#f6f1d9', '#e9f0ff', '#ffe9e9'][i % 4];
    const x = 14 + (i % 3) * 78, y = 14 + ((i / 3) | 0) * 56;
    g.fillRect(x, y, 70 + rnd(-8, 0), 50 + rnd(-10, 0));
    g.fillStyle = 'rgba(40,40,60,0.6)';
    for (let k = 0; k < 6; k++) g.fillRect(x + 5, y + 6 + k * 7, rnd(25, 60), 2);
    if (i % 4 === 1) { g.fillStyle = '#c62828'; g.fillRect(x + 5, y + 4, 40, 6); }
  }
  return tex(c);
}

export function yellowBoard() {
  const [c, g] = canvas(128, 192);
  g.fillStyle = '#f2c230'; g.fillRect(0, 0, 128, 192);
  g.fillStyle = '#c0392b'; g.fillRect(10, 130, 108, 40);
  g.fillStyle = '#fff'; g.font = 'bold 22px sans-serif'; g.fillText('i', 58, 160);
  g.fillStyle = 'rgba(60,40,0,0.7)';
  for (let k = 0; k < 10; k++) g.fillRect(12, 14 + k * 11, rnd(50, 100), 3);
  return tex(c);
}

// Cat eye: iris with vertical slit pupil
export function catEye() {
  const [c, g] = canvas(128);
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, '#6f7a2a'); grd.addColorStop(0.35, '#b1a457'); grd.addColorStop(0.7, '#d7b765');
  grd.addColorStop(0.9, '#b07818'); grd.addColorStop(1, '#2a1a06');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 140; i++) {
    const a = rnd(0, Math.PI * 2), r0 = rnd(12, 30), r1 = rnd(36, 60);
    g.strokeStyle = Math.random() < 0.5 ? `rgba(80,60,10,${rnd(0.1, 0.35)})` : `rgba(255,220,120,${rnd(0.05, 0.2)})`;
    g.lineWidth = rnd(0.5, 1.5);
    g.beginPath(); g.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0); g.lineTo(64 + Math.cos(a) * r1, 64 + Math.sin(a) * r1); g.stroke();
  }
  const pg = g.createRadialGradient(64, 64, 0, 64, 64, 30);
  pg.addColorStop(0, '#020202'); pg.addColorStop(0.9, '#050403'); pg.addColorStop(1, 'rgba(5,4,3,0)');
  g.fillStyle = pg;
  g.beginPath(); g.ellipse(64, 64, 25, 35, 0, 0, Math.PI * 2); g.fill();
  return tex(c);
}

export function softDot() {
  const [c, g] = canvas(64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.4, 'rgba(255,240,200,0.5)');
  grd.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return tex(c);
}

// Blob shadow for small things under trees etc.
export function blobShadow() {
  const [c, g] = canvas(64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return tex(c, false);
}

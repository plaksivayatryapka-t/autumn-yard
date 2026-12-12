import { FOLIAGE_LAYER } from './post.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { catEye } from './textures.js';

// Cat model: the "Walking Cat" sculpt by Lali3d (CC BY-NC-SA 4.0), rigged in Blender by
// tools/make_cat_sculpt.py (tools/make_cat.py builds the older procedural cat): one skinned mesh + skeleton.
// Coat pattern is painted in the shader from bind-pose positions and per-bone body
// regions; fur comes from offset "shells"; animation drives the bones procedurally.

const NOISE = `
float h31(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i+vec3(0,0,0)),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

// Region per bone: 0 body, 1 head, 2 front leg, 3 hind lower leg, 4 thigh, 5 tail, 6 ear
function regionOf(name) {
  if (/^ear_/.test(name)) return 6;
  if (name === 'head') return 1;
  if (/^(upperarm|forearm|fpaw)_/.test(name)) return 2;
  if (/^(shin|foot|toes)_/.test(name)) return 3;
  if (/^thigh_/.test(name)) return 4;
  if (/^tail_/.test(name)) return 5;
  return 0;
}

const COAT_FN = `
uniform vec3 uBase, uStripe, uWhite, uWarm, uHead, uTailBase;
uniform float uWhiteAmt;
${NOISE}
// .rgb coat colour before white, .a white mask
vec4 coatBody(vec3 p, float n) {
  vec3 col = mix(uBase, uWarm, smoothstep(-0.02, -0.18, p.z) * smoothstep(0.27, 0.16, p.y) * 0.4);
  float flank = smoothstep(0.13, 0.19, p.y);
  float s = sin(p.z * 210.0 + n * 6.0 + 2.4 * sin(p.y * 32.0 + p.z * 23.0) + abs(p.x) * 32.0);
  float broken = smoothstep(0.25, 0.55, vnoise(p * vec3(30.0, 60.0, 12.0)));
  col = mix(col, uStripe, smoothstep(0.04, 0.96, s) * flank * mix(0.18, 0.88, broken));
  col = mix(col, uStripe, smoothstep(0.38, 0.79, vnoise(p * vec3(95.0, 245.0, 78.0))) * flank * 0.68); // ticking
  col = mix(col, uStripe, smoothstep(0.03, 0.005, abs(p.x) + (n - 0.5) * 0.01) * smoothstep(0.255, 0.29, p.y) * 0.85);
  float w = smoothstep(0.155 + uWhiteAmt * 0.03, 0.135 + uWhiteAmt * 0.03, p.y + (n - 0.5) * 0.03);
  float bib = p.z - 0.1 - abs(p.x) * (1.15 - uWhiteAmt * 0.5) + (0.3 - p.y) * 0.06 + (n - 0.5) * 0.03;
  w = max(w, smoothstep(0.0, 0.02, bib) * smoothstep(0.28, 0.25, p.y - (p.z - 0.13) * 0.9 + (n - 0.5) * 0.02));
  // White ruff wraps over the shoulders.
  float collar = p.z + 0.48 * (p.y - 0.27) + 0.024 * (n - 0.5);
  return vec4(col, max(w, smoothstep(0.066, 0.08, collar)));
}
vec4 coatHead(vec3 q, float n) {
  // head-local coords (x left, y up, z forward); eyes at (+-0.025, 0.005, 0.04), nose tip z 0.065
  float ax = abs(q.x);
  vec3 col = mix(uBase, uWarm, 0.28);
  float crown = smoothstep(0.009, 0.026, q.y) * (1.0 - smoothstep(0.03, 0.048, ax));
  float fleck = vnoise(q * vec3(340.0, 155.0, 210.0));
  col = mix(col, uStripe, smoothstep(0.42, 0.82, fleck) * crown * 0.65);
  // forehead "M": thin vertical lines running back over the crown
  col = mix(col, uStripe, smoothstep(0.22, 0.87, sin(ax * 375.0 + 1.57 + n * 3.4 + fleck * 1.9 - q.y * 72.0)) * crown * 0.95);
  col = mix(col, uStripe, smoothstep(0.35, 0.85, sin(q.z * 140.0 + ax * 40.0 + n * 2.0)) * crown * smoothstep(0.01, -0.02, q.z) * 0.8);
  // dark line from the outer eye corner back across the cheek, and a second one below it
  float l1 = abs(q.y - 0.006 + (ax - 0.034) * 0.35) - 0.0028;
  col = mix(col, uStripe, smoothstep(0.003, 0.0, l1) * smoothstep(0.032, 0.04, ax) * step(-0.02, q.z));
  float l2 = abs(q.y + 0.011 + (ax - 0.04) * 0.55) - 0.0024;
  col = mix(col, uStripe, smoothstep(0.003, 0.0, l2) * smoothstep(0.038, 0.048, ax) * step(-0.02, q.z) * 0.85);
  // white: narrow blaze up between the eyes ending in a point, widening below the eyes into
  // white cheeks, muzzle and chin
  float e = (n - 0.5) * 0.006;
  float bw = 0.012 + max(0.0, 0.002 - q.y) * 1.55
             - max(0.0, q.y - 0.004) * 0.41;
  float w = (1.0 - smoothstep(bw - 0.0015, bw + 0.0015, abs(q.x + 0.002) + e))
            * smoothstep(0.0, 0.018, q.z);
  w = max(w, smoothstep(-0.03, -0.038, q.y + e) * step(-0.035, q.z)); // under the jaw
  return vec4(col, w);
}
vec4 coatEar(vec3 p, vec3 nrm, float n) {
  // outside: tabby; inside (faces forward): pale skin with light hair streaks
  vec3 outside = mix(uBase, uStripe, 0.35);
  float tuft = smoothstep(0.43, 0.4, p.y) * smoothstep(0.45, 0.85, vnoise(p * vec3(700.0, 180.0, 700.0)));
  float hair = tuft + 0.25 * vnoise(p * 400.0);
  vec3 inside = mix(vec3(0.26, 0.19, 0.17), uWhite, clamp(0.03 + 0.42 * hair, 0.0, 1.0));
  return vec4(mix(outside, inside, smoothstep(-0.1, 0.65, nrm.z)), 0.0);
}
vec4 coatFront(vec3 p, float n) {
  vec3 col = mix(uBase, uStripe, smoothstep(0.25, 0.8, sin(p.y * 186.0 + n * 3.4 + p.z * 29.0)) * 0.95);
  // One striped sleeve, one mostly white leg.
  float sock = 0.054 + 0.18 * step(0.0, p.x);
  float sleeve = smoothstep(sock, sock + 0.012, p.y + (n - 0.5) * 0.028)
               * (1.0 - smoothstep(0.145, 0.167, p.z + 0.18 * (p.y - 0.16)));
  return vec4(col, 1.0 - sleeve);
}
vec4 coatHindLow(vec3 p, float n) {
  vec3 col = mix(uBase, uStripe, smoothstep(0.3, 0.8, sin(p.y * 90.0 + n * 2.0)) * 0.8);
  return vec4(col, smoothstep(0.104, 0.085, p.y + (n - 0.5) * 0.01));
}
vec4 coatThigh(vec3 p, float n) {
  vec3 col = mix(mix(uBase, uWarm, 0.14), uStripe, smoothstep(0.45, 0.85, sin(p.y * 236.0 + p.z * 58.0 + n * 4.5)) * 0.9);
  return vec4(col, smoothstep(0.15, 0.12, p.y));
}
vec4 coatTail(vec3 p, float n) {
  float d = length(p - uTailBase);
  vec3 col = mix(uStripe, uBase, 0.75);
  col = mix(col, uStripe, smoothstep(0.2, 0.7, sin(d * 153.0 + n * 4.5)) * (0.56 + 0.42 * n));
  col = mix(col, uStripe, smoothstep(0.21, 0.29, d));
  return vec4(col, 0.0);
}
vec4 coat(vec3 p, vec4 rA, float rThigh, float rEar, vec3 nrm) {
  float n = vnoise(p * 40.0) * 0.6 + vnoise(p * 110.0) * 0.4;
  float wb = max(0.0, 1.0 - rA.x - rA.y - rA.z - rA.w - rThigh - rEar);
  vec4 c = coatBody(p, n) * wb;
  if (rA.x > 0.001) c += coatHead(p - uHead, n) * rA.x;
  if (rA.y > 0.001) c += coatFront(p, n) * rA.y;
  if (rA.z > 0.001) c += coatHindLow(p, n) * rA.z;
  if (rA.w > 0.001) c += coatTail(p, n) * rA.w;
  if (rThigh > 0.001) c += coatThigh(p, n) * rThigh;
  if (rEar > 0.001) {
    // ear bones also weight the top of the skull: only the ear plates get ear colours
    vec3 q = p - uHead;
    c += mix(coatHead(q, n), coatEar(p, nrm, n), smoothstep(0.043, 0.058, q.y)) * rEar;
  }
  vec3 col = mix(c.rgb, uWhite, clamp(c.a, 0.0, 1.0));
  // Fine, directional ticking on the tabby hairs.
  float tick = vnoise(p * vec3(690.0, 830.0, 315.0));
  float grain = 0.54 * tick + 0.46 * vnoise(p * 1250.0);
  col *= mix(0.24 + 1.52 * grain, 0.91 + 0.18 * grain, c.a);
  return vec4(col, c.a);
}
`;

function coatMaterial(pal, meta, regions, shell = null) {
  const m = shell
    ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, alphaToCoverage: true, transparent: false })
    : new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.85, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.5, 0.47, 0.42) });
  m.onBeforeCompile = (sh) => {
    m.userData.shader = sh; // for debugging / live tuning
    Object.assign(sh.uniforms, {
      uBase: { value: new THREE.Color(pal.base) }, uStripe: { value: new THREE.Color(pal.stripe) },
      uWhite: { value: new THREE.Color(pal.white) }, uWarm: { value: new THREE.Color(pal.warm) },
      uWhiteAmt: { value: pal.whiteAmt }, uHead: { value: new THREE.Vector3(...meta.headCenter) },
      uTailBase: { value: new THREE.Vector3(...meta.tailBase) },
      uRegion: { value: regions }, uShell: { value: shell ? shell.layer : 0 }, uDebug: { value: 0 }, uFurLen: { value: shell ? shell.len : 0 },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uRegion[${regions.length}]; uniform float uShell, uFurLen;
        varying vec3 vP, vN0; varying vec4 vRA; varying float vRT, vRE;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vP = position; vN0 = normal;
        vRA = vec4(0.0); vRT = 0.0; vRE = 0.0;
        #ifdef USE_SKINNING
        for (int i = 0; i < 4; i++) {
          float r = uRegion[int(skinIndex[i])]; float wgt = skinWeight[i];
          if (r > 0.5 && r < 1.5) vRA.x += wgt; else if (r > 1.5 && r < 2.5) vRA.y += wgt;
          else if (r > 2.5 && r < 3.5) vRA.z += wgt; else if (r > 5.5) vRE += wgt; else if (r > 4.5) vRA.w += wgt; else if (r > 3.5) vRT += wgt;
        }
        #endif`)
      .replace('#include <skinning_vertex>', `#include <skinning_vertex>
        // short fur on face and legs, longer on the tail; combed backward and drooping slightly
        float regionLen = 1.0 - vRA.x * 0.6 - vRA.y * 0.45 - vRA.z * 0.45 + vRA.w * 0.6 - vRE * 0.6;
        float off = uShell * uFurLen * regionLen;
        transformed += normalize(objectNormal) * off;
        transformed.z -= off * 0.6 * uShell;
        transformed.y -= off * 0.35 * uShell;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vP, vN0; varying vec4 vRA; varying float vRT, vRE; uniform float uShell, uDebug;
        ${COAT_FN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec4 c = coat(vP, vRA, vRT, vRE, normalize(vN0));
          diffuseColor.rgb = c.rgb;
          if (uDebug > 2.5) diffuseColor.rgb = vec3(vRA.x, vRE, vRA.w + vRT);   // regions: head red, ear green, tail/thigh blue
          else if (uDebug > 1.5) diffuseColor.rgb = vec3(c.a);                // white mask
          else if (uDebug > 0.5) diffuseColor.rgb = c.rgb;
          if (uShell > 0.0) {
            // fur strands: one jittered strand per ~1.4 mm cell, thinning toward the tips
            vec3 cell = vP * 720.0;
            vec3 id = floor(cell);
            vec3 jit = vec3(h31(id), h31(id + 7.1), h31(id + 13.7)) * 0.5 + 0.25;
            float d = length(fract(cell) - jit);
            float r = 0.48 * (1.0 - pow(uShell, 0.8)) + 0.05;
            float alive = step(uShell, 0.3 + 0.7 * h31(id + 3.3)); // strands of different lengths
            diffuseColor.a = alive * smoothstep(r, r * 0.55, d);
            if (diffuseColor.a < 0.02) discard;
            diffuseColor.rgb *= mix(0.82, 1.06, uShell);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + 0.02, smoothstep(0.55, 1.0, uShell) * 0.5);
          } else {
            diffuseColor.rgb *= 0.9;
          }
        }`);
  };
  m.customProgramCacheKey = () => `catcoat-${pal.name}-${shell ? 'shell' : 'base'}`;
  return m;
}

export const PALETTES = {
  // from the close-up photo: cool grey-brown mackerel tabby, warm brown haunch, white bib/face/paws
  tabby: { name: 'tabby', base: '#827f79', warm: '#98775c', stripe: '#17171d', white: '#fafaff', whiteAmt: 0.5 },
  kitten: { name: 'kitten', base: '#a29d97', warm: '#a8a097', stripe: '#6e6964', white: '#f4f2ee', whiteAmt: 1.0 },
};

let ASSET = null;
export async function loadCatAsset() {
  if (ASSET) return ASSET;
  const [gltf, meta] = await Promise.all([
    new GLTFLoader().loadAsync('models/cat.glb'),
    fetch('models/cat.json').then((r) => r.json()),
  ]);
  if (meta.eyeR) {
    // Shape the rest mesh once so fur, shadows and facial landmarks move together.
    const [cx, cy, cz] = meta.headCenter;
    const smooth = THREE.MathUtils.smoothstep;
    function shapeFace(v) {
      const y = v.y - cy, z = v.z - cz;
      const lowerFace = smooth(y, -0.08, -0.045);
      const cheek = smooth(z, -0.035, 0.015) * (1 - smooth(y, -0.025, 0.018));
      v.x += (v.x - cx) * 0.095 * cheek * lowerFace;
      v.y += 0.008 * lowerFace * smooth(-y, 0.005, 0.044) * smooth(z, -0.025, 0.04);
      v.z -= 0.44 * Math.max(0, z - 0.042);
      return v;
    }
    gltf.scene.traverse((mesh) => {
      if (!mesh.isSkinnedMesh) return;
      const geo = mesh.geometry, pos = geo.attributes.position;
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        if (v.y > cy - 0.08) shapeFace(v);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      geo.computeVertexNormals();
    });
    const landmark = a => shapeFace(new THREE.Vector3(...a)).toArray();
    meta.nose = landmark(meta.nose);
    meta.mouth = landmark(meta.mouth);
    meta.whiskers = meta.whiskers.map(landmark);
  }
  ASSET = { gltf, meta };
  return ASSET;
}

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export class Cat {
  constructor(palette = PALETTES.tabby, scale = 1, { shells = 10 } = {}) {
    const { gltf, meta } = ASSET;
    this.meta = meta;
    this.root = new THREE.Group();
    const model = cloneSkinned(gltf.scene);
    this.root.add(model);
    let skinned = null;
    model.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
    this.mesh = skinned;
    const skel = skinned.skeleton;
    this.bones = {};
    for (const b of skel.bones) this.bones[b.name] = b;
    const regions = skel.bones.map((b) => regionOf(b.name));
    skinned.material = coatMaterial(palette, meta, regions);
    skinned.castShadow = true; skinned.receiveShadow = true;
    skinned.frustumCulled = false;
    this.shells = [];
    for (let i = 1; i <= shells; i++) {
      const sm = new THREE.SkinnedMesh(skinned.geometry, coatMaterial(palette, meta, regions, { layer: i / shells, len: 0.0065 }));
      sm.bind(skel, skinned.bindMatrix);
      sm.frustumCulled = false;
      sm.receiveShadow = true;
      sm.layers.set(FOLIAGE_LAYER);
      skinned.parent.add(sm);
      this.shells.push(sm);
    }

    // rest-pose data (model space == root space while the root is identity)
    this.root.updateMatrixWorld(true);
    this.rest = {};
    for (const [name, b] of Object.entries(this.bones)) {
      const pq = b.parent ? b.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
      const inv = pq.clone().invert();
      this.rest[name] = {
        q: b.quaternion.clone(), p: b.position.clone(), invParent: inv,
        ax: X.clone().applyQuaternion(inv), ay: Y.clone().applyQuaternion(inv), az: Z.clone().applyQuaternion(inv),
      };
    }

    // head frame: model-aligned axes, origin at the head centre, carried by the head bone
    const hb = this.bones.head;
    const hc = new THREE.Vector3(...meta.headCenter);
    this.head = new THREE.Object3D();
    hb.add(this.head);
    const m = hb.matrixWorld.clone().invert().multiply(new THREE.Matrix4().makeTranslation(hc.x, hc.y, hc.z));
    m.decompose(this.head.position, this.head.quaternion, this.head.scale);
    // Scale the head and its attached features together after computing the rest frame.
    if (meta.eyeR) hb.scale.multiplyScalar(1.13);
    const rel = (a) => new THREE.Vector3(...a).sub(hc);

    // Eyes: dark eyeball, iris disc, glossy cornea, and an eyelid shell with an almond
    // opening cut in the shader (blinks by narrowing the opening, black rim like real cats).
    const irisMat = new THREE.MeshStandardMaterial({ map: catEye(), roughness: 0.35 });
    const corneaMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, roughness: 0.0, clearcoat: 1, clearcoatRoughness: 0.0, depthWrite: false });
    this.eyes = [];
    // sculpted model: meta gives the eyeball centres + radius; old generated model: fixed offsets
    const R = meta.eyeR ? meta.eyeR * 1.23 : 0.0102, ballZ = meta.eyeR ? 0 : -0.004;
    meta.eyes.forEach((e, i) => {
      const sx = i === 0 ? 1 : -1;
      const g = new THREE.Object3D();
      g.position.copy(rel(e)).add(new THREE.Vector3(0, 0, meta.eyeR ? -0.0006 : -0.0028));
      g.quaternion.setFromUnitVectors(Z, new THREE.Vector3(sx * 0.16, 0.05, 1).normalize());
      this.head.add(g);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), new THREE.MeshStandardMaterial({ color: 0x120d08, roughness: 0.5 }));
      ball.position.z = ballZ; g.add(ball);
      // iris: a cap on the eyeball (curved, so the lids can close over it), planar-mapped
      const capGeo = new THREE.SphereGeometry(R * 1.004, 32, 12, 0, Math.PI * 2, 0, 1.05);
      capGeo.rotateX(Math.PI / 2);
      const cp = capGeo.attributes.position, cuv = capGeo.attributes.uv;
      const ir = R * 1.004 * Math.sin(1.05);
      for (let k = 0; k < cp.count; k++) cuv.setXY(k, cp.getX(k) / ir * 0.5 + 0.5, cp.getY(k) / ir * 0.5 + 0.5);
      const iris = new THREE.Mesh(capGeo, irisMat);
      iris.position.z = ballZ; g.add(iris);
      const cornea = new THREE.Mesh(new THREE.SphereGeometry(R * 1.06, 24, 12, 0, Math.PI * 2, 0, 0.85), corneaMat);
      cornea.rotation.x = Math.PI / 2; cornea.position.z = ballZ; g.add(cornea);
      const lidMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(palette.base).lerp(new THREE.Color(palette.warm), 0.38), roughness: 0.9 });
      const lidU = { uOpen: { value: 1 }, uSide: { value: sx }, uLiner: { value: new THREE.Color(0x0b0806) } };
      lidMat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, lidU);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = normalize(position);');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP; uniform float uOpen, uSide; uniform vec3 uLiner;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            {
              float x = vLP.x / 0.84;
              float y = vLP.y - x * 0.2 * uSide;           // outer corner higher (slanted almond)
              float h = uOpen * 0.48 * pow(max(0.0, 1.0 - x * x), 0.7);
              float edge = abs(y) - h;
              if (vLP.z > 0.0 && abs(x) < 1.0 && edge < 0.0) discard;
              diffuseColor.rgb = mix(uLiner, diffuseColor.rgb, smoothstep(0.04, 0.14, edge));
            }`);
      };
      lidMat.customProgramCacheKey = () => 'catlid';
      const lid = new THREE.Mesh(new THREE.SphereGeometry(R * 1.07, 32, 24), lidMat);
      lid.position.z = ballZ; g.add(lid);
      this.eyes.push({ g, lidU });
    });
    // nose: small rounded triangle (rhinarium), tilted with the muzzle
    const ns = new THREE.Shape();
    ns.moveTo(-0.0062, 0.003); ns.quadraticCurveTo(0, 0.005, 0.0062, 0.003);
    ns.lineTo(0.0012, -0.0042); ns.quadraticCurveTo(0, -0.0052, -0.0012, -0.0042); ns.closePath();
    const nGeo = new THREE.ExtrudeGeometry(ns, { depth: 0.003, bevelEnabled: true, bevelSize: 0.0011, bevelThickness: 0.0011, bevelSegments: 2, curveSegments: 8 });
    const nose = new THREE.Mesh(nGeo, new THREE.MeshStandardMaterial({ color: 0xd39893, roughness: 0.45 }));
    const np = rel(meta.nose);
    nose.position.copy(np).add(new THREE.Vector3(0, 0, -0.003)); nose.rotation.x = -0.22; nose.scale.setScalar(meta.eyeR ? 0.91 : 1);
    this.head.add(nose);
    // mouth: philtrum + two curves
    const mouthPts = [[0, -0.005, 0.0], [0, -0.009, -0.001]];
    const mouthMat = new THREE.LineBasicMaterial({ color: 0x2a1c18 });
    const mline = (pts) => this.head.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(([x, y, z]) => np.clone().add(new THREE.Vector3(x, y, z)))), mouthMat));
    mline(mouthPts);
    for (const sx of [-1, 1]) mline([[0, -0.009, -0.001], [sx * 0.004, -0.011, -0.002], [sx * 0.008, -0.010, -0.003], [sx * 0.011, -0.009, -0.005]]);
    // whiskers: curved, drooping, varied length; plus a few over the eyes
    const wMat = new THREE.LineBasicMaterial({ color: 0xf4f1ea, transparent: true, opacity: 0.55 });
    meta.whiskers.forEach((w, i) => {
      const sx = i === 0 ? 1 : -1, o = rel(w);
      for (let q = 0; q < 7; q++) {
        const row = (q % 3) - 1, len = 0.045 + Math.random() * 0.02;
        const start = o.clone().add(new THREE.Vector3(sx * 0.002 * q, row * 0.0035, -0.002 * (q % 2)));
        const dir = new THREE.Vector3(sx, -0.08 + row * 0.18 + (Math.random() - 0.5) * 0.1, 0.25 - q * 0.06).normalize();
        const pts = [];
        for (let t = 0; t <= 6; t++) {
          const f = t / 6;
          pts.push(start.clone().addScaledVector(dir, len * f).add(new THREE.Vector3(0, -0.013 * f * f, -0.016 * f * f)));
        }
        this.head.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wMat));
      }
      const brow = rel(meta.eyes[i]).add(new THREE.Vector3(sx * 0.004, 0.012, 0.004));
      for (let q = 0; q < 2; q++) {
        const pts = [];
        for (let t = 0; t <= 4; t++) { const f = t / 4; pts.push(brow.clone().add(new THREE.Vector3(sx * 0.007 * f, 0.014 * f - 0.004 * f * f + q * 0.002, -0.005 * f))); }
        this.head.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wMat));
      }
    });
    this.mouth = new THREE.Object3D(); this.mouth.position.copy(rel(meta.mouth)); this.head.add(this.mouth);

    this.root.scale.setScalar(scale);
    this.phase = 0; this.sit = 0; this.nap = 0; this.air = 0;
    this.t = Math.random() * 10; this.blinkT = 2;
    this.lookYaw = 0; this.lookPitch = 0; this.lookTarget = null;
    this.gaze = { yaw: 0, pitch: 0, t: 1 };
    this.ears = { L: { yaw: 0, pitch: 0, ty: 0, tp: 0 }, R: { yaw: 0, pitch: 0, ty: 0, tp: 0 }, t: 2 };
    this.slowBlink = 0;
    this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion(); this._v = new THREE.Vector3();
  }

  // Show n of the fur shells (0 = none), spread evenly through the coat depth
  setFurLayers(n) {
    const N = this.shells.length;
    this.shells.forEach((s, i) => { s.visible = n > 0 && ((i + 1) % Math.max(1, Math.round(N / n)) === 0); });
  }

  // Rotate a bone relative to its rest pose about model-space axes (pitch: lateral x, yaw: up, roll: forward).
  _pose(name, pitch, yaw = 0, roll = 0) {
    const b = this.bones[name], r = this.rest[name];
    if (!b) return;
    this._q.setFromAxisAngle(r.ax, pitch);
    if (yaw) this._q.premultiply(this._q2.setFromAxisAngle(r.ay, yaw));
    if (roll) this._q.premultiply(this._q2.setFromAxisAngle(r.az, roll));
    b.quaternion.copy(this._q).multiply(r.q);
  }

  animate(dt, { speed = 0, grounded = true, vy = 0, sitting = false, napping = false, turn = 0, climbing = false, reverse = false }) {
    this.t += dt;
    const k = (a, b, rr) => a + (b - a) * (1 - Math.exp(-rr * dt));
    const L = THREE.MathUtils.lerp;
    const run = THREE.MathUtils.smoothstep(speed, 2.6, 3.6);
    const stride = L(0.42, 0.95, run);
    this.phase = (this.phase + (reverse ? -1 : 1) * (speed / stride) * dt + 1) % 1;
    const grip = this.grip = k(this.grip ?? 0, climbing ? 1 : 0, 14);
    this.sit = k(this.sit, sitting && !napping ? 1 : 0, 5);
    this.nap = k(this.nap, napping ? 1 : 0, 3);
    this.air = k(this.air, grounded ? 0 : 1, 14);
    const moving = THREE.MathUtils.clamp(speed / 1.2, 0, 1) * (1 - this.air);
    const ph = this.phase * Math.PI * 2;
    const walkOff = { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 };
    const runOff = { LF: 0, RF: 0.08, LH: 0.5, RH: 0.58 };
    const A = L(0.45, 0.85, run) * moving;
    const P = this.poseTune || {};
    const sitPitch = -(P.sitPitch ?? 0.6) * this.sit;

    for (const side of ['L', 'R']) {
      for (const front of [true, false]) {
        const key = side + (front ? 'F' : 'H');
        const p = ph + L(walkOff[key], runOff[key], run) * Math.PI * 2;
        const swing = -Math.sin(p) * A; // + = foot moves back
        const lift = Math.max(0, Math.cos(p)) * A; // foot travelling forward, off the ground
        if (front) {
          let up = swing - grip * 0.42, lo = lift * 1.2 + grip * 0.22;
          up = L(up, -0.55, this.air); lo = L(lo, 0.25, this.air);
          up = L(up, -sitPitch, this.sit); lo = L(lo, 0, this.sit);
          up = L(up, P.napArm ?? -1.25, this.nap); lo = L(lo, P.napFore ?? 2.4, this.nap);
          this._pose(`upperarm_${side}`, up);
          this._pose(`forearm_${side}`, lo);
          this._pose(`fpaw_${side}`, -lo * 0.8);
        } else {
          let th = swing * 0.9 - grip * 0.32, sh = -lift * 0.9 + grip * 0.48, ft = lift * 0.7;
          th = L(th, 0.6, this.air); sh = L(sh, 0.3, this.air);
          // sit: thigh slightly down-forward, shin folded back under the haunch, foot flat and forward
          th = L(th, P.sitThigh ?? -0.1, this.sit); sh = L(sh, P.sitShin ?? 1.53, this.sit); ft = L(ft, P.sitFoot ?? -2.02, this.sit);
          th = L(th, -0.9, this.nap); sh = L(sh, -1.2, this.nap); ft = L(ft, 1.4, this.nap);
          this._pose(`thigh_${side}`, th);
          this._pose(`shin_${side}`, sh);
          this._pose(`foot_${side}`, ft);
          this._pose(`toes_${side}`, L(-ft * 0.5, 0.46, this.sit));
        }
      }
    }
    const bob = Math.sin(ph * 2) * (0.006 + 0.01 * run) * moving;
    const breathe = Math.sin(this.t * 2.2) * 0.003 * (1 - moving);
    const hb = this.bones.hips, hr = this.rest.hips;
    this._v.set(0, bob + breathe - (P.sitDrop ?? 0.17) * this.sit - 0.11 * this.nap, -0.02 * this.sit).applyQuaternion(hr.invParent);
    hb.position.copy(hr.p).add(this._v);
    const shift = Math.sin(this.t * 0.45) * 0.03 * (1 - moving) * (1 - this.nap); // idle weight shifting
    this._pose('hips', sitPitch + Math.sin(ph) * 0.05 * run * moving + (vy > 0 ? -0.12 : 0.1) * this.air, shift * 0.5,
      THREE.MathUtils.clamp(-turn * 0.12, -0.12, 0.12) * moving + shift);
    this._pose('spine', Math.sin(ph * 2) * 0.04 * run * moving + Math.sin(this.t * 2.2) * 0.012 * (1 - moving), Math.sin(ph) * 0.06 * moving * (1 - run) - shift * 0.6);

    // idle gaze: quick head turns to new points of interest, then hold (saccades)
    const G = this.gaze;
    G.t -= dt;
    if (G.t < 0) {
      G.t = 1.2 + Math.random() * 3.2;
      G.yaw = (Math.random() - 0.5) * 1.1; G.pitch = (Math.random() - 0.6) * 0.4;
      if (Math.random() < 0.25) { G.yaw = 0; G.pitch = 0; }
    }
    let ly = G.yaw * (1 - moving) + (moving ? turn * 0.25 : 0);
    let lp = G.pitch * (1 - moving);
    if (this.lookTarget) {
      const local = this.root.worldToLocal(this.lookTarget.clone());
      ly = THREE.MathUtils.clamp(Math.atan2(local.x, local.z - 0.2), -1.0, 1.0);
      lp = THREE.MathUtils.clamp(-Math.atan2(local.y - 0.37, Math.hypot(local.x, local.z)), -0.6, 0.5);
    }
    this.lookYaw = k(this.lookYaw, ly, 7); this.lookPitch = k(this.lookPitch, lp, 7);
    // ears: swivel toward where the cat looks, plus random twitches
    const E = this.ears;
    E.t -= dt;
    if (E.t < 0) {
      E.t = 0.8 + Math.random() * 4;
      const which = Math.random() < 0.4 ? ['L', 'R'] : [Math.random() < 0.5 ? 'L' : 'R'];
      for (const sd of which) { E[sd].ty = (Math.random() - 0.3) * 0.9 * (sd === 'L' ? 1 : -1); E[sd].tp = -Math.random() * 0.35; }
    }
    for (const sd of ['L', 'R']) {
      const ear = E[sd];
      ear.ty *= Math.exp(-dt * 1.6); ear.tp *= Math.exp(-dt * 2.2);
      ear.yaw = k(ear.yaw, ear.ty + this.lookYaw * 0.35, 18); ear.pitch = k(ear.pitch, ear.tp - 0.4 * this.nap, 18);
      this._pose(`ear_${sd}`, ear.pitch, ear.yaw);
    }
    this._pose('neck', -sitPitch * 0.7 - 0.12 * run * moving + 0.4 * this.nap + grip * 0.24, this.lookYaw * 0.4 * (1 - this.nap));
    this._pose('head', -sitPitch * 0.3 + this.lookPitch * (1 - this.nap) + Math.sin(ph * 2) * 0.03 * moving + 0.25 * this.nap,
      this.lookYaw * 0.6 * (1 - this.nap), -0.35 * this.nap + 0.32 * this.lookYaw * this.sit);

    // tail: upright with a hooked tip when walking, low "J" with a flicking tip when idle
    const flick = Math.sin(this.t * 2.6) * 0.18 + Math.sin(this.t * 4.1) * 0.08;
    for (let i = 0; i < 10; i++) {
      const f = i / 10;
      const walkP = i === 0 ? 1.55 : i < 6 ? 0.04 : 0.32;
      const idleP = i === 0 ? 0.15 : i < 6 ? -0.1 : 0.16;
      let pitch = L(idleP, walkP, moving);
      let yaw = Math.sin(this.t * (moving > 0.5 ? 3 : 1.2) - i * 0.45) * (0.03 + 0.07 * f) * (1 - this.nap * 0.8);
      if (i >= 7) yaw += flick * (1 - moving) * (1 - this.nap);
      // sitting: tail goes back and down to the ground, then lies along it curling round the side
      pitch = L(pitch, i === 0 ? (P.sitTail0 ?? 0.9) : i < 4 ? 0.13 : 0.0, this.sit);
      pitch = L(pitch, i === 0 ? -0.2 : 0.0, this.nap);
      pitch -= run * moving * (i === 0 ? 1.2 : 0.06);
      pitch = L(pitch, i === 0 ? 0.28 : -0.035, grip);
      this._pose(`tail_${i}`, pitch, (this.sit * (i > 2 ? 0.28 : 0) + this.nap * 0.3 * (i > 0 ? 1 : 0)) + yaw);
    }

    // blinks; when sitting calmly, the occasional slow "cat kiss" blink
    this.blinkT -= dt;
    let open = 1;
    if (this.blinkT < 0) {
      open = 0.05;
      if (this.blinkT < -0.11) { this.blinkT = 2.5 + Math.random() * 4.5; if (this.sit > 0.8 && Math.random() < 0.35) this.slowBlink = 1.4; }
    }
    if (this.slowBlink > 0) { this.slowBlink -= dt; open = Math.min(open, 0.2 + 0.8 * Math.abs(this.slowBlink - 0.7) / 0.7); }
    open = Math.min(open, 1 - this.nap);
    this.eyeOpen = k(this.eyeOpen ?? 1, open, open < (this.eyeOpen ?? 1) ? 40 : 14);
    for (const e of this.eyes) e.lidU.uOpen.value = this.eyeOpen;
  }
}

import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { buildWorld } from './world.js';
import { loadPropModels } from './props.js';
import { windUniforms } from './vegetation.js';
import { Cat, PALETTES, loadCatAsset } from './cat.js';
import { Input, Player, FollowCam } from './player.js';
import { GroundLeaves, FallingLeaves } from './leaves.js';
import { Game } from './game.js';
import { Sfx } from './audio.js';
import { makePost } from './post.js';
import { Quality, gpuName, PRESETS } from './quality.js';
import { isTouch, setupTouch, goFullscreen } from './touch.js';

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xdcc6a0, 45, 170);
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 500);
const post = makePost(renderer, scene, camera);

// ---------- golden low sun from the south-south-east ----------
const SUN_DIR = new THREE.Vector3(0.32, 0.44, 0.84).normalize();
const sun = new THREE.DirectionalLight(0xffcf96, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 220 });
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.025;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x6a5232, 0.35);
scene.add(hemi);

// HDRI sky + image-based light; rotate so its sun sits roughly where ours is
new HDRLoader().setDataType(THREE.FloatType).load('hdri/autumn_park_2k.hdr', (tex) => {
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const { width, height, data } = tex.image;
  // Find the sun, then clamp it: its huge values overflow during PMREM filtering
  // (NaN on up-facing surfaces). The directional light provides the sun instead.
  let best = 0, bi = 0;
  const CAP = 24;
  for (let i = 0; i < width * height; i++) {
    const l = data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2];
    if (l > best) { best = l; bi = i; }
    if (l > CAP) { const k = CAP / l; data[i * 4] *= k; data[i * 4 + 1] *= k; data[i * 4 + 2] *= k; }
  }
  // store as half float: many phone GPUs cannot linearly filter 32-bit float textures
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(data[i], 60000));
  tex.image.data = half; tex.type = THREE.HalfFloatType;
  tex.needsUpdate = true;
  const u = (bi % width) / width;
  const hdrAz = (u - 0.5) * Math.PI * 2; // equirect longitude
  const ourAz = Math.atan2(SUN_DIR.x, SUN_DIR.z);
  const rot = new THREE.Euler(0, ourAz - hdrAz + Math.PI / 2, 0);
  scene.background = tex; scene.environment = tex;
  scene.backgroundRotation.copy(rot); scene.environmentRotation.copy(rot);
  scene.backgroundIntensity = 0.85;
  scene.environmentIntensity = 0.55;
  scene.backgroundBlurriness = 0.02;
});

// ---------- world ----------
await loadPropModels();
const world = buildWorld(scene);
const surfaceY = () => 0;
const ground = new GroundLeaves(scene, 16000, world.area, world.density, surfaceY);
const falling = new FallingLeaves(scene, world.crowns, 260, ground.atlas, surfaceY);

await loadCatAsset();
const cat = new Cat(PALETTES.tabby, 1, { shells: 10 });
scene.add(cat.root);
const player = new Player(cat, world.col);
player.place(new THREE.Vector3(-13.6, 0, -14), world.spawnYaw);
const input = new Input(renderer.domElement);
const cam = new FollowCam(camera);
cam.yaw = world.spawnYaw - 0.5; cam.pitch = 0.28; cam.dist = 2.6; cam.curDist = 2.6;
cam.target.copy(player.pos).add(new THREE.Vector3(0, 0.3, 0));

const sfx = new Sfx();
const game = new Game({ scene, camera, world, player, sfx, atlas: ground.atlas });
game.onNap = () => { cam.auto = 1; };

const quality = new Quality({ renderer, post, sun, cats: [cat, game.kitten], scene, ground, falling, toast: (t) => game.toast(t, 3500) });
quality.apply();
// GPU sanity: warn when the browser renders on the CPU / Intel GPU, and when it loses the GPU mid-game
const gpuWarn = document.getElementById('gpuwarn');
const localDev = /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname);
function checkGpu() {
  const g = quality.gpu;
  if (g.software) gpuWarn.innerHTML = localDev
    ? '<b>The browser is rendering on the CPU (SwiftShader)</b>, so it is very slow. Close this window and start the game with <code>./play.sh</code> to use the NVIDIA GPU.'
    : '<b>Your browser is rendering without the graphics card</b>, so it is very slow. Turn on hardware acceleration in the browser settings.';
  else if (g.integrated && !isTouch) gpuWarn.innerHTML = localDev
    ? 'Running on the <b>Intel</b> GPU. For full quality start the game with <code>./play.sh</code> (NVIDIA).'
    : 'Running on integrated graphics, so quality is set to Low (press <b>Q</b> to change).';
  else gpuWarn.innerHTML = '';
  gpuWarn.classList.toggle('show', !!gpuWarn.innerHTML);
  if (g.integrated) setTimeout(() => gpuWarn.classList.remove('show'), g.software ? 20000 : 8000);
}
checkGpu();
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (!started) { const le = document.getElementById('loaderr'); le.style.display = 'block'; le.textContent = 'The browser lost the GPU. Close this window and run ./play.sh gl'; }
  gpuWarn.innerHTML = '<b>The browser lost the GPU</b> (driver reset). Waiting for it to come back…';
  gpuWarn.classList.add('show');
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  quality.gpu = gpuName(renderer);
  quality.apply(quality.gpu.integrated ? PRESETS.low : quality.preset);
  checkGpu();
});

// ---------- UI ----------
const title = document.getElementById('title');
let started = false;
const playBtn = document.getElementById('play');
if (isTouch) setupTouch(input, document.getElementById('prompt'));
// tap the fps label to change graphics quality (no Q key on phones)
document.getElementById('fps').addEventListener('click', () => quality.cycle());
playBtn.disabled = false; playBtn.textContent = 'Play';
playBtn.addEventListener('click', () => {
  title.classList.add('hide');
  started = true;
  sfx.start();
  if (isTouch) goFullscreen();
  else renderer.domElement.requestPointerLock?.();
});
renderer.domElement.addEventListener('click', () => { if (started && !input.locked && !isTouch) renderer.domElement.requestPointerLock?.(); });
document.getElementById('continue').addEventListener('click', () => {
  document.getElementById('end').classList.remove('show');
  cam.auto = 0; sfx.purr(0);
  game.setQuest('Free roam', 'The yard is yours. Chase leaves, meow at the kitten, nap in the sun.');
  game.stage = 'free';
  if (!isTouch) renderer.domElement.requestPointerLock?.();
});
addEventListener('keydown', (e) => {
  if (e.code === 'KeyH') document.getElementById('help').classList.toggle('hide');
  if (e.code === 'KeyN') sfx.setMuted(!sfx.muted);
  if (e.code === 'KeyQ') quality.cycle();
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  quality.apply();
});

// ---------- loop ----------
const timer = new THREE.Timer();
const wind = new THREE.Vector3(0.25, 0, 0.1);
const fps = { t: 0, n: 0, el: document.getElementById('fps') };

function frame(now) {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 1 / 20);
  const t = timer.getElapsed();
  windUniforms.uTime.value = t;
  windUniforms.uWind.value = 0.8 + Math.sin(t * 0.21) * 0.35 + Math.sin(t * 0.07) * 0.2;
  wind.x = 0.25 * windUniforms.uWind.value;

  if (window.__poseTest) {
    // debug: drive the cat's animation directly (used by the screenshot tools)
    cat.animate(dt, window.__poseTest);
  } else if (started) {
    const ev = player.update(dt, input, cam.yaw);
    if (player.climb) cam.yaw += player.climb.orbit;
    for (const e of ev) {
      if (e === 'step') sfx.step(world.density(player.pos.x, player.pos.z) > 0.3 && player.pos.y < 0.05, player.speed > 3);
      if (e === 'land') sfx.land();
    }
    const kicked = ground.kick(player.pos, player.vel, player.speed);
    if (kicked > 2) sfx.rustle(kicked);
    game.update(dt, input);
  } else {
    // idle title: cat sits on the path, camera slowly orbits
    cat.animate(dt, { speed: 0, sitting: true });
    cam.yaw += dt * 0.08;
    game.hog.update(dt, null);
    game.kitten.animate(dt, { sitting: true });
  }
  const focus = player.pos.clone().add(new THREE.Vector3(0, player.napping ? 0.2 : 0.3, 0));
  // Frame both cats on the trunk as the kitten catches up.
  if (player.climb) focus.y -= THREE.MathUtils.clamp((player.pos.y - game.kitten.root.position.y) * 0.5, -0.45, 0.5);
  if (window.__camOverride) { camera.position.copy(window.__camOverride.pos); camera.lookAt(window.__camOverride.look); }
  else cam.update(dt, started ? input : { dx: 0, dy: 0, wheel: 0, down: () => false }, focus, world.blockers, player.yaw, player.speed > 0.5);

  // swing + seesaw idle motion
  world.swingPivot.rotation.x = Math.sin(t * 1.1) * 0.06 * windUniforms.uWind.value;

  ground.update(dt);
  falling.update(dt, t, wind);
  sfx.update(dt, windUniforms.uWind.value);

  // shadow camera follows the cat, snapped to texels to avoid shimmering
  const c = player.pos;
  const texel = (2 * quality.preset.extent) / sun.shadow.mapSize.x;
  const snap = (v) => Math.round(v / texel) * texel;
  sun.target.position.set(snap(c.x), 0, snap(c.z));
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 100);

  post.render();
  input.endFrame();
  if (started) quality.tick(dt);

  fps.t += dt; fps.n++;
  if (fps.t > 0.5) { fps.el.textContent = `${Math.round(fps.n / fps.t)} fps · ${quality.preset.name} · ${quality.gpu.short}`; fps.t = 0; fps.n = 0; }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { scene, camera, renderer, player, game, cam, world };
window.__post = post;
window.__quality = quality;

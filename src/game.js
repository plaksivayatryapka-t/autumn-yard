import * as THREE from 'three';
import { Hedgehog } from './hedgehog.js';
import { Cat, PALETTES } from './cat.js';
import { mapleLeafMesh, appleMesh, Sparkles, Nest } from './leaves.js';

const $ = (id) => document.getElementById(id);
const rnd = (a, b) => a + Math.random() * (b - a);

const LEAVES_NEEDED = 8;
const APPLES_NEEDED = 3;

export class Game {
  constructor({ scene, camera, world, player, sfx, atlas }) {
    Object.assign(this, { scene, camera, world, player, sfx });
    this.stage = 'meet';
    this.items = []; // {mesh, kind, pos, base, active, carried}
    this.carrying = null;
    this.leavesIn = 0; this.applesIn = 0;
    this.sparkles = new Sparkles(scene, 260);
    this.t = 0;
    this.bubbles = [];
    this.sniffT = 0; this.sniffCd = 0;

    this.nest = new Nest(scene, world.nestPos, atlas);
    this.hog = new Hedgehog();
    this.hog.root.position.copy(world.nestPos).add(new THREE.Vector3(0.25, 0, 0.45));
    this.hog.root.rotation.y = 0.6;
    scene.add(this.hog.root);

    // kitten sitting on the sidecar with a leaf on its head
    this.kitten = new Cat(PALETTES.kitten, 0.58, { shells: 6 });
    this.kitten.root.position.copy(world.kitten);
    this.kitten.root.rotation.y = -Math.PI / 2 + 0.4;
    scene.add(this.kitten.root);
    this.kittenLeaf = mapleLeafMesh();
    this.kittenLeaf.scale.setScalar(0.75 / 0.58 * 0.6);
    this.kittenLeaf.position.set(0.005, 0.068, -0.005);
    this.kittenLeaf.rotation.set(0.3, 0.6, 0.2);
    this.kitten.head.add(this.kittenLeaf);
    this.kittenHasLeaf = true;

    // nap spot marker
    this.napMarker = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 32), new THREE.MeshBasicMaterial({ color: 0xffd37a, transparent: true, opacity: 0.0, depthWrite: false }));
    this.napMarker.rotation.x = -Math.PI / 2; this.napMarker.position.copy(world.napSpot).add(new THREE.Vector3(0, 0.01, 0));
    scene.add(this.napMarker);

    this.ui = {
      quest: $('quest'), prompt: $('prompt'), toast: $('toast'), bubble: $('bubble'), end: $('end'), count: $('count'),
    };
    this.setQuest('Say hello to the hedgehog in the front garden', 'It lives under the lilac between the two entrances.');
  }

  // ---------- UI ----------
  setQuest(title, hint = '') {
    this.ui.quest.innerHTML = `<div class="q-title">${title}</div>${hint ? `<div class="q-hint">${hint}</div>` : ''}`;
    this.ui.quest.classList.remove('pop'); void this.ui.quest.offsetWidth; this.ui.quest.classList.add('pop');
  }
  toast(text, ms = 2200) {
    const el = this.ui.toast; el.textContent = text; el.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => el.classList.remove('show'), ms);
  }
  say(who, lines, done) {
    // who: Object3D to anchor; lines: array of strings shown one after another
    this.bubbleQueue = { who, lines: [...lines], t: 0, done };
    this._nextLine();
  }
  _nextLine() {
    const q = this.bubbleQueue;
    if (!q) return;
    if (!q.lines.length) { this.ui.bubble.classList.remove('show'); const d = q.done; this.bubbleQueue = null; d && d(); return; }
    const line = q.lines.shift();
    this.ui.bubble.textContent = line;
    this.ui.bubble.classList.add('show');
    q.t = Math.max(2.2, line.length * 0.055);
    if (q.who === this.hog.root) this.sfx.hedgehog();
    if (q.who === this.kitten.root) this.sfx.meow(1.6);
  }

  // ---------- items ----------
  spawnLeaves() {
    for (const s of this.world.leafSpots) {
      if (s.kitten) continue;
      this.addItem('leaf', s.p);
    }
  }
  spawnApples() { for (const p of this.world.appleSpots) this.addItem('apple', p); }
  addItem(kind, p) {
    const mesh = kind === 'leaf' ? mapleLeafMesh() : appleMesh();
    mesh.position.copy(p);
    this.scene.add(mesh);
    const it = { mesh, kind, base: p.clone(), active: true, ph: Math.random() * 6 };
    this.items.push(it);
    return it;
  }

  // ---------- interaction ----------
  _interactables() {
    if (this.player.climb) return [];
    const cat = this.player.pos;
    const list = [];
    const hogP = this.hog.root.position;
    const nearHog = this.hog.root.visible && cat.distanceTo(hogP) < 1.2;
    if (this.carrying) {
      const nearNest = cat.distanceTo(this.world.nestPos) < 1.3 || nearHog;
      const wanted = (this.stage === 'leaves' && this.carrying.kind === 'leaf') || (this.stage === 'apples' && this.carrying.kind === 'apple');
      if (nearNest && wanted) list.push({ label: this.carrying.kind === 'leaf' ? 'Add leaf to the nest' : 'Give apple to the hedgehog', fn: () => this.deliver() });
      else list.push({ label: 'Drop', fn: () => this.drop() });
    } else {
      let best = null, bd = 0.55;
      for (const it of this.items) {
        if (!it.active) continue;
        const dx = it.mesh.position.x - cat.x, dz = it.mesh.position.z - cat.z, dy = Math.abs(it.mesh.position.y - cat.y);
        const d = Math.hypot(dx, dz);
        if (d < bd && dy < 0.45) { bd = d; best = it; }
      }
      if (best) list.push({ label: best.kind === 'leaf' ? 'Pick up maple leaf' : 'Pick up apple', fn: () => this.pickUp(best) });
    }
    if (!this.carrying && nearHog && this.hog.state !== 'burrow') list.push({ label: this.stage === 'meet' ? 'Sniff noses with the hedgehog' : 'Talk to the hedgehog', fn: () => this.talkHog() });
    const kp = this.kitten.root.position;
    if (Math.hypot(cat.x - kp.x, cat.z - kp.z) < 1.5) list.push({ label: 'Say hi to the kitten', fn: () => this.talkKitten() });
    if (this.stage === 'nap' && cat.distanceTo(this.world.napSpot) < 0.6) list.push({ label: 'Curl up for a nap', fn: () => this.nap() });
    return list;
  }

  pickUp(it) {
    it.active = false;
    this.carrying = it;
    this.player.cat.mouth.add(it.mesh);
    if (it.kind === 'leaf') { it.mesh.position.set(0, -0.01, 0.06); it.mesh.rotation.set(-1.2, 0, 0); it.mesh.scale.setScalar(0.8); }
    else { it.mesh.position.set(0, -0.035, 0.02); it.mesh.rotation.set(0, 0, 0); it.mesh.scale.setScalar(0.8); }
    this.sfx.chime([660, 990]);
    this.sparkles.emit(this.player.pos.clone().add(new THREE.Vector3(0, 0.3, 0)), 0.2, 0.4, 12);
  }

  drop() {
    const it = this.carrying; if (!it) return;
    this.carrying = null;
    const p = this.player.cat.mouth.getWorldPosition(new THREE.Vector3());
    this.scene.add(it.mesh);
    it.mesh.scale.setScalar(1); it.mesh.rotation.set(0, Math.random() * 6, 0);
    it.base.set(p.x, this.player.pos.y, p.z);
    it.mesh.position.copy(it.base);
    it.active = true;
  }

  deliver() {
    const it = this.carrying; if (!it) return;
    this.carrying = null;
    it.mesh.removeFromParent();
    this.sparkles.emit(this.world.nestPos.clone().add(new THREE.Vector3(0, 0.2, 0)), 0.3, 0.5, 30);
    if (it.kind === 'leaf') {
      this.leavesIn++;
      this.nest.setFill(this.leavesIn / LEAVES_NEEDED);
      this.sfx.chime([784, 1175]);
      this.sfx.rustle(5);
      this._updateCount();
      if (this.leavesIn >= LEAVES_NEEDED) {
        this.stage = 'talk2';
        this.sfx.chime([523, 659, 784, 1047]);
        this.say(this.hog.root, ['Fyr-fyr! What a cozy nest!', 'Winter is long though… a little snack would be nice.', 'Could you find three apples? People drop them around the yard.'], () => {
          this.stage = 'apples'; this.spawnApples(); this._updateCount();
          this.setQuest('Find apples for the hedgehog', 'Press F to sniff around.');
        });
      } else {
        const lines = ['Fyr! Thank you!', 'Oh, that one is crunchy!', 'Almost a roof!', 'Fyr-fyr, soft…', 'Lovely colour!', 'More, more!', 'Just a few left!'];
        this.say(this.hog.root, [lines[(this.leavesIn - 1) % lines.length]]);
      }
    } else {
      this.applesIn++;
      this.sfx.chime([880, 1320]);
      this._updateCount();
      if (this.applesIn >= APPLES_NEEDED) {
        this.stage = 'goodnight';
        this.sfx.chime([523, 659, 784, 1047, 1319]);
        this.say(this.hog.root, ['Three apples! I am ready for winter.', 'Thank you, kitty. Good night… see you in spring.'], () => this.hogToBed());
      } else this.say(this.hog.root, ['Mmm, apple!']);
    }
  }

  hogToBed() {
    const n = this.world.nestPos;
    const front = n.clone().add(new THREE.Vector3(0, 0, 0.35));
    this.hog.walkTo(front);
    this.hog.onArrive = () => {
      this.hog.walkTo(n.clone());
      this.hog.onArrive = () => { this.hog.state = 'burrow'; this.sfx.rustle(6); };
    };
    this.stage = 'nap';
    this.setQuest('Find a sunny bench for a nap', 'The bench by the second entrance is warm.');
    this.napMarker.material.opacity = 0.8;
    this._updateCount();
  }

  nap() {
    this.player.napping = true;
    this.player.place(this.world.napSpot, this.player.yaw);
    this.stage = 'end';
    this.napMarker.material.opacity = 0;
    this.sfx.purr(1);
    this.onNap && this.onNap();
    setTimeout(() => this.ui.end.classList.add('show'), 4500);
  }

  talkHog() {
    if (this.stage === 'meet') {
      this.stage = 'talk1';
      this.say(this.hog.root, ['Fyr! Oh, a kitty.', 'Winter is coming and my nest is so thin…', 'Big maple leaves make the warmest blanket. Could you bring me eight?'], () => {
        this.stage = 'leaves'; this.spawnLeaves(); this._updateCount();
        this.setQuest('Bring big maple leaves to the hedgehog\'s nest', 'Pick up with E, carry one at a time. Press F to sniff for leaves.');
        this.toast('Tip: Space jumps onto benches and fences');
      });
    } else if (this.stage === 'leaves') this.say(this.hog.root, [`${LEAVES_NEEDED - this.leavesIn} more maple leaves, please!`]);
    else if (this.stage === 'apples') this.say(this.hog.root, [`${APPLES_NEEDED - this.applesIn} more apples… sniff, sniff!`]);
    else this.say(this.hog.root, ['Fyr…']);
  }

  talkKitten() {
    if (this.kittenHasLeaf && (this.stage === 'leaves')) {
      this.kittenHasLeaf = false;
      const p = this.kittenLeaf.getWorldPosition(new THREE.Vector3());
      this.kittenLeaf.removeFromParent();
      const it = this.addItem('leaf', p);
      it.falling = { vy: 0, target: new THREE.Vector3(p.x - 0.7, 0, p.z + 0.25) };
      it.active = false;
      this.say(this.kitten.root, ['Mrrp? (the kitten shakes its head — the leaf flutters down)']);
    } else {
      const lines = ['Mew!', 'Mrrp!', 'Mew? (the kitten wants to play)'];
      this.say(this.kitten.root, [lines[(Math.random() * lines.length) | 0]]);
    }
  }

  _updateCount() {
    const c = this.ui.count;
    if (this.stage === 'leaves') c.textContent = `🍁 ${this.leavesIn} / ${LEAVES_NEEDED}`;
    else if (this.stage === 'apples' || this.stage === 'talk2') c.textContent = `🍎 ${this.applesIn} / ${APPLES_NEEDED}`;
    else c.textContent = '';
    c.style.display = c.textContent ? 'block' : 'none';
  }

  sniffTarget() {
    if (this.carrying) return this.world.nestPos.clone();
    if (this.stage === 'meet') return this.hog.root.position.clone();
    if (this.stage === 'nap') return this.world.napSpot.clone();
    let best = null, bd = Infinity;
    for (const it of this.items) {
      if (!it.active) continue;
      const d = it.mesh.position.distanceTo(this.player.pos);
      if (d < bd) { bd = d; best = it.mesh.position; }
    }
    if (!best && this.kittenHasLeaf && this.stage === 'leaves') best = this.kitten.root.position;
    return best ? best.clone() : null;
  }

  // ---------- per frame ----------
  update(dt, input) {
    this.t += dt;
    const cat = this.player.pos;
    // interaction prompt
    const acts = this._interactables();
    const a = acts[0];
    this.ui.prompt.innerHTML = a ? `<b>${document.body.classList.contains('touch') ? 'Tap' : 'E'}</b> ${a.label}` : '';
    this.ui.prompt.classList.toggle('show', !!a);
    if (input.hit('KeyE') && a && !this.player.napping) a.fn();
    if (input.hit('KeyM')) { this.sfx.meow(1 + rnd(-0.08, 0.08)); this.player.idle = Math.min(this.player.idle, 2); }

    // sniff: sparkle trail toward the nearest thing that matters
    this.sniffCd -= dt;
    if (input.hit('KeyF') && this.sniffCd <= 0) { this.sniffT = 2.2; this.sniffCd = 1.0; this.sfx.rustle(2); }
    if (this.sniffT > 0) {
      this.sniffT -= dt;
      const tgt = this.sniffTarget();
      if (tgt) {
        const from = cat.clone().add(new THREE.Vector3(0, 0.25, 0));
        const dir = tgt.clone().add(new THREE.Vector3(0, 0.15, 0)).sub(from);
        const L = Math.min(dir.length(), 8);
        dir.normalize();
        for (let i = 0; i < 3; i++) {
          const s = Math.random() * L;
          const p = from.clone().addScaledVector(dir, s);
          p.y += Math.sin(s * 3 + this.t * 6) * 0.06;
          this.sparkles.emit(p, 0.05, 0.08, 1);
        }
      }
    }

    // items: bob/spin, sparkle, kitten leaf falling
    for (const it of this.items) {
      if (it.falling) {
        const f = it.falling;
        it.mesh.position.lerp(new THREE.Vector3(f.target.x, it.mesh.position.y, f.target.z), dt * 1.5);
        it.mesh.position.y = Math.max(0, it.mesh.position.y - dt * 0.5);
        it.mesh.rotation.z = Math.sin(this.t * 6) * 0.6;
        if (it.mesh.position.y <= 0.001) { it.falling = null; it.active = true; it.base.copy(it.mesh.position); it.mesh.rotation.z = 0; }
        continue;
      }
      if (!it.active) continue;
      it.ph += dt;
      it.mesh.position.y = it.base.y + 0.02 + Math.sin(it.ph * 2) * 0.012;
      it.mesh.rotation.y += dt * 0.6;
      it.mesh.userData.mat.emissiveIntensity = 0.2 + 0.2 * (Math.sin(it.ph * 3) * 0.5 + 0.5);
      if (Math.random() < dt * 4) this.sparkles.emit(it.mesh.position, 0.12, 0.2, 1);
    }
    // kitten leaf glints too
    if (this.kittenHasLeaf && this.stage === 'leaves' && Math.random() < dt * 3) this.sparkles.emit(this.kittenLeaf.getWorldPosition(new THREE.Vector3()), 0.08, 0.15, 1);

    // nap marker pulse
    if (this.stage === 'nap') {
      this.napMarker.material.opacity = 0.5 + 0.35 * Math.sin(this.t * 3);
      if (Math.random() < dt * 5) this.sparkles.emit(this.world.napSpot, 0.25, 0.2, 1);
    }

    // hedgehog + kitten
    this.hog.update(dt, cat);
    const kp = this.kitten.root.position;
    this.kitten.lookTarget = cat.distanceTo(kp) < 4 ? cat.clone().add(new THREE.Vector3(0, 0.25, 0)) : null;
    this.kitten.animate(dt, { speed: 0, grounded: true, sitting: true });
    this.player.cat.lookTarget = this.hog.root.visible && cat.distanceTo(this.hog.root.position) < 1.6 ? this.hog.root.position.clone().add(new THREE.Vector3(0, 0.08, 0)) : null;
    if (this.stage === 'end') this.player.cat.lookTarget = null;
    // purring near the hedgehog after helping
    if (this.stage !== 'end') this.sfx.purr(this.leavesIn >= LEAVES_NEEDED && cat.distanceTo(this.world.nestPos) < 2 ? 0.6 : 0);

    this.nest.update(dt);
    this.sparkles.update(dt);

    // speech bubble follows its speaker on screen
    if (this.bubbleQueue) {
      const q = this.bubbleQueue;
      q.t -= dt;
      if (q.t <= 0 || input.hit('Enter')) this._nextLine();
      if (this.bubbleQueue) {
        const p = q.who.getWorldPosition(new THREE.Vector3());
        p.y += q.who === this.hog.root ? 0.35 : 0.55;
        p.project(this.camera);
        const el = this.ui.bubble;
        const vis = p.z < 1;
        el.style.opacity = vis ? '' : '0';
        el.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`;
        el.style.top = `${(-p.y * 0.5 + 0.5) * innerHeight}px`;
      }
    }
  }
}

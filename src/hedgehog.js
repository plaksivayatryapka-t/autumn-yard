import * as THREE from 'three';

const rnd = (a, b) => a + Math.random() * (b - a);

export class Hedgehog {
  constructor() {
    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.root.add(this.body);
    const skin = new THREE.MeshStandardMaterial({ color: 0x8a6a50, roughness: 0.9 });
    const face = new THREE.MeshStandardMaterial({ color: 0xb89676, roughness: 0.85 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.2 });

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), skin);
    belly.scale.set(1.0, 0.7, 1.35); belly.position.y = 0.085; belly.castShadow = true;
    this.body.add(belly);
    // spines: instanced cones over the upper/back hemisphere of an ellipsoid
    const n = 520;
    const cone = new THREE.ConeGeometry(0.0065, 0.065, 4, 4); cone.translate(0, 0.035, 0);
    const cols = cone.attributes.position.array.length / 3;
    const colorArr = new Float32Array(cols * 3);
    for (let i = 0; i < cols; i++) {
      const y = cone.attributes.position.getY(i);
      const c = y > 0.06 ? [0.8, 0.72, 0.6] : y > 0.045 ? [0.5, 0.42, 0.32] : y > 0.012 ? [0.12, 0.09, 0.07] : [0.3, 0.23, 0.17];
      colorArr.set(c, i * 3);
    }
    cone.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
    const spines = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    let k = 0;
    while (k < n) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.1, 1), rnd(-1, 1));
      if (d.lengthSq() > 1 || d.lengthSq() < 0.2) continue;
      d.normalize();
      if (d.z > 0.55 && d.y < 0.6) continue; // keep the face clear
      const p = new THREE.Vector3(d.x * 0.1, 0.085 + d.y * 0.07, d.z * 0.135);
      const dir = d.clone(); dir.z -= 0.9; dir.y += 0.15; dir.normalize(); // swept back
      q.setFromUnitVectors(up, dir);
      const s = rnd(0.8, 1.2);
      m.compose(p, q, new THREE.Vector3(s, s * rnd(0.85, 1.15), s));
      spines.setMatrixAt(k++, m);
    }
    spines.castShadow = true;
    this.body.add(spines);
    this.spines = spines;

    this.head = new THREE.Group(); this.head.position.set(0, 0.075, 0.12); this.body.add(this.head);
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 14), face);
    snout.rotation.x = Math.PI / 2; snout.position.z = 0.04; snout.castShadow = true;
    this.head.add(snout);
    const cheeks = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), face);
    cheeks.scale.set(1, 0.85, 0.8); this.head.add(cheeks);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), black); nose.position.z = 0.096; this.head.add(nose);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), black);
      eye.position.set(sx * 0.026, 0.02, 0.03); this.head.add(eye);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), face);
      ear.scale.set(1, 1, 0.5); ear.position.set(sx * 0.04, 0.04, -0.01); this.head.add(ear);
    }
    this.feet = [];
    for (const [x, z] of [[0.05, 0.07], [-0.05, 0.07], [0.055, -0.06], [-0.055, -0.06]]) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), face);
      f.scale.set(1, 0.6, 1.4); f.position.set(x, 0.012, z);
      this.root.add(f); this.feet.push(f);
    }
    this.t = 0; this.phase = 0;
    this.target = null; this.speed = 0;
    this.state = 'idle'; // idle | walk | burrow | hidden
    this.hidden = 0;
    this.lookAt = null;
  }

  walkTo(p) { this.target = p.clone(); this.state = 'walk'; }

  update(dt, catPos) {
    this.t += dt;
    let moving = 0;
    if (this.state === 'walk' && this.target) {
      const d = this.target.clone().sub(this.root.position); d.y = 0;
      const dist = d.length();
      if (dist < 0.05) { this.state = this.onArrive ? 'arrive' : 'idle'; }
      else {
        const want = Math.atan2(d.x, d.z);
        let dy = want - this.root.rotation.y;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.root.rotation.y += dy * Math.min(1, dt * 5);
        const sp = Math.min(0.35, dist * 2);
        this.root.position.addScaledVector(d.normalize(), sp * dt);
        moving = 1;
      }
    }
    if (this.state === 'arrive') { const f = this.onArrive; this.onArrive = null; this.state = 'idle'; f && f(); }
    if (this.state === 'idle' && catPos) {
      // turn toward the cat when it's near
      const d = catPos.clone().sub(this.root.position);
      if (d.length() < 2.5) {
        const want = Math.atan2(d.x, d.z);
        let dy = want - this.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.root.rotation.y += dy * Math.min(1, dt * 2);
      }
    }
    if (this.state === 'burrow') {
      this.hidden = Math.min(1, this.hidden + dt * 0.6);
      this.root.position.y = -0.17 * this.hidden;
      this.body.rotation.z = Math.sin(this.t * 20) * 0.05 * (1 - this.hidden);
      if (this.hidden >= 1) { this.state = 'hidden'; this.root.visible = false; }
    }
    this.phase += dt * 9 * moving;
    this.body.position.y = Math.abs(Math.sin(this.phase)) * 0.008 * moving;
    this.body.rotation.z = Math.sin(this.phase) * 0.05 * moving;
    this.feet.forEach((f, i) => { f.position.y = 0.012 + Math.max(0, Math.sin(this.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0))) * 0.012 * moving; });
    // sniffing
    const sniff = Math.sin(this.t * 14) * 0.5 + 0.5;
    this.head.rotation.x = -0.1 + Math.sin(this.t * 1.3) * 0.12 + sniff * 0.04;
    this.head.rotation.y = Math.sin(this.t * 0.7) * 0.3;
    // breathing spines
    this.spines.scale.setScalar(1 + Math.sin(this.t * 2.5) * 0.015);
  }
}

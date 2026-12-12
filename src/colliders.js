// Tiny collision world for a small character: oriented boxes and vertical cylinders.
// Things lower than the step height are walkable; taller things block,
// but anything can be stood on if you land on top of it.

export class Colliders {
  constructor() {
    this.items = [];
    this.trees = [];
    this.bounds = { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 };
  }

  // Oriented box: centre (x,z), half extents (hx,hz), yaw rot, vertical range y0..y1
  box(x, z, hx, hz, y0, y1, rot = 0, tag) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const r = Math.hypot(hx, hz);
    this.items.push({ t: 0, x, z, hx, hz, y0, y1, c, s, r, tag });
  }

  cyl(x, z, radius, y0, y1, tag) {
    this.items.push({ t: 1, x, z, rad: radius, y0, y1, r: radius, tag });
  }

  // Use the same tapered segments as the bark, including each tree's random lean.
  tree(points) {
    const base = points[0], top = points.at(-1);
    const r = Math.max(...points.map(v => Math.hypot(v.p.x - base.p.x, v.p.z - base.p.z) + v.r));
    const tree = { t: 1, tag: 'tree', x: base.p.x, z: base.p.z, r, y0: 0, y1: top.p.y, points };
    this.items.push(tree);
    this.trees.push(tree);
  }

  trunkAt(tree, y) {
    const path = tree.points;
    let i = 1;
    while (i < path.length - 1 && path[i].p.y < y) i++;
    const a = path[i - 1], b = path[i];
    const f = Math.max(0, Math.min(1, (y - a.p.y) / (b.p.y - a.p.y)));
    return { x: a.p.x + (b.p.x - a.p.x) * f, z: a.p.z + (b.p.z - a.p.z) * f,
      rad: a.r + (b.r - a.r) * f };
  }

  // world->local for boxes
  _local(it, px, pz) {
    const dx = px - it.x, dz = pz - it.z;
    return [dx * it.c + dz * it.s, -dx * it.s + dz * it.c];
  }

  // Highest surface under a circle (x,z,rad) that is at or below maxY.
  groundAt(x, z, rad, maxY) {
    let g = 0;
    for (const it of this.items) {
      if (it.points) continue; // no invisible platform at the climb limit
      const ddx = x - it.x, ddz = z - it.z;
      if (ddx * ddx + ddz * ddz > (it.r + rad) ** 2) continue;
      if (it.y1 > maxY) continue;
      if (it.y1 <= g) continue;
      const inset = rad * 0.35; // need a bit of footing to stand on something
      if (it.t === 0) {
        const [lx, lz] = this._local(it, x, z);
        if (Math.abs(lx) <= it.hx + inset && Math.abs(lz) <= it.hz + inset) g = it.y1;
      } else if (ddx * ddx + ddz * ddz <= (it.rad + inset) ** 2) g = it.y1;
    }
    return g;
  }

  // Push the circle out of anything it can't step onto. Mutates pos.
  resolve(pos, rad, height, step) {
    for (let pass = 0; pass < 2; pass++) {
      for (const it of this.items) {
        if (it.points && (pos.x - it.x) ** 2 + (pos.z - it.z) ** 2 > (it.r + rad) ** 2) continue;
        const shape = it.points ? this.trunkAt(it, pos.y + height / 2) : it;
        const ddx = pos.x - shape.x, ddz = pos.z - shape.z;
        if (ddx * ddx + ddz * ddz > ((shape.rad ?? it.r) + rad) ** 2) continue;
        if (it.y1 <= pos.y + step) continue; // walk/step over it
        if (it.y0 >= pos.y + height) continue; // passes overhead
        if (it.t === 0) {
          const [lx, lz] = this._local(it, pos.x, pos.z);
          const cx = Math.max(-it.hx, Math.min(it.hx, lx));
          const cz = Math.max(-it.hz, Math.min(it.hz, lz));
          let dx = lx - cx, dz = lz - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 >= rad * rad) continue;
          let nx, nz, pen;
          if (d2 > 1e-8) {
            const d = Math.sqrt(d2); nx = dx / d; nz = dz / d; pen = rad - d;
          } else {
            // centre inside: push out along the shallowest axis
            const px = it.hx - Math.abs(lx), pz = it.hz - Math.abs(lz);
            if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; pen = px + rad; } else { nx = 0; nz = Math.sign(lz) || 1; pen = pz + rad; }
          }
          // local -> world
          const wx = nx * it.c - nz * it.s, wz = nx * it.s + nz * it.c;
          pos.x += wx * pen; pos.z += wz * pen;
        } else {
          const d = Math.sqrt(ddx * ddx + ddz * ddz);
          const min = shape.rad + rad;
          if (d >= min) continue;
          const nx = d > 1e-6 ? ddx / d : 1, nz = d > 1e-6 ? ddz / d : 0;
          pos.x += nx * (min - d); pos.z += nz * (min - d);
        }
      }
    }
    const b = this.bounds;
    pos.x = Math.max(b.minX, Math.min(b.maxX, pos.x));
    pos.z = Math.max(b.minZ, Math.min(b.maxZ, pos.z));
  }

  // Anything overhead within the cat's body? (for landing on top while falling)
  ceilingAt(x, z, rad, y) {
    let c = Infinity;
    for (const it of this.items) {
      if (it.y0 <= y) continue;
      const ddx = x - it.x, ddz = z - it.z;
      if (ddx * ddx + ddz * ddz > (it.r + rad) ** 2) continue;
      if (it.t === 0) {
        const [lx, lz] = this._local(it, x, z);
        if (Math.abs(lx) <= it.hx && Math.abs(lz) <= it.hz) c = Math.min(c, it.y0);
      } else if (ddx * ddx + ddz * ddz <= it.rad ** 2) c = Math.min(c, it.y0);
    }
    return c;
  }
}

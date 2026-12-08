// Graphics quality presets, GPU detection and automatic step-down.
// Measured (1600x900, dpr 1.5): RTX 4060 ~60 fps with full-res GTAO, ~240 without;
// Intel UHD (RPL-S) 3.6 fps on "high", ~47 fps on "low".

export const PRESETS = {
  high: { key: 'high', name: 'High', dpr: 1.5, post: true, gtao: true, shadow: 4096, extent: 26, fur: 10, cards: 1, foliageShadows: true, leaves: 1, falling: 1 },
  medium: { key: 'medium', name: 'Medium', dpr: 1.25, post: true, gtao: false, shadow: 2048, extent: 22, fur: 5, cards: 0.75, foliageShadows: true, leaves: 0.8, falling: 0.6 },
  phone: { key: 'phone', name: 'Phone', dpr: 1.25, post: false, gtao: false, shadow: 1024, extent: 12, fur: 0, cards: 0.4, foliageShadows: false, leaves: 0.3, falling: 0.25 },
  low: { key: 'low', name: 'Low', dpr: 1.0, post: false, gtao: false, shadow: 1024, extent: 16, fur: 0, cards: 0.5, foliageShadows: false, leaves: 0.5, falling: 0.35 },
};
import { isTouch } from './touch.js';
const ORDER = isTouch ? ['high', 'medium', 'low', 'phone'] : ['high', 'medium', 'low'];

export function gpuName(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  // null when the context is lost (e.g. the browser's GPU process crashed)
  const raw = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'unknown (GPU lost)';
  const software = /SwiftShader|llvmpipe|softpipe|Software/i.test(raw);
  const integrated = software || (/Intel|Mesa|Radeon\(TM\) Graphics|Apple M/i.test(raw) && !/NVIDIA|GeForce|RTX/i.test(raw));
  const short = software ? 'CPU (software!)' : /NVIDIA|GeForce|RTX/i.test(raw) ? (raw.match(/(RTX|GTX)\s*\d+\w*/i)?.[0] || 'NVIDIA')
    : /Intel/i.test(raw) ? 'Intel integrated' : raw.replace(/^ANGLE \(|\)$/g, '').slice(0, 28);
  return { raw, short, integrated, software };
}

export class Quality {
  constructor(ctx) {
    this.ctx = ctx; // { renderer, post, sun, cats, scene, ground, falling, toast }
    this.gpu = gpuName(ctx.renderer);
    const forced = new URLSearchParams(location.search).get('q');
    this.manual = !!PRESETS[forced];
    this.preset = PRESETS[forced] || (isTouch ? PRESETS.phone : this.gpu.integrated ? PRESETS.low : PRESETS.high);
    this.dprScale = 1;
    this.win = { t: 0, n: 0, slow: 0 };
  }

  apply(p = this.preset) {
    this.preset = p;
    const { renderer, post, sun, cats, scene, ground, falling } = this.ctx;
    renderer.setPixelRatio(Math.min(devicePixelRatio, p.dpr * this.dprScale));
    renderer.setSize(innerWidth, innerHeight);
    post.enabled = p.post;
    if (post.gtao) post.gtao.enabled = p.gtao;
    post.setSize(innerWidth, innerHeight);
    if (sun.shadow.mapSize.x !== p.shadow) {
      sun.shadow.map?.dispose(); sun.shadow.map = null;
      sun.shadow.mapSize.set(p.shadow, p.shadow);
    }
    Object.assign(sun.shadow.camera, { left: -p.extent, right: p.extent, top: p.extent, bottom: -p.extent });
    sun.shadow.camera.updateProjectionMatrix();
    for (const c of cats) c.setFurLayers(p.fur);
    scene.traverse((o) => {
      if (!o.userData.fullCount) return;
      const f = o.userData.kind === 'cards' ? p.cards : o.userData.kind === 'falling' ? p.falling : p.leaves;
      o.count = Math.max(1, Math.floor(o.userData.fullCount * f));
      if (o.userData.kind === 'cards') o.castShadow = p.foliageShadows;
    });
    void ground; void falling;
  }

  cycle() {
    const i = ORDER.indexOf(this.preset.key);
    this.manual = true;
    this.dprScale = 1;
    this.apply(PRESETS[ORDER[(i + 1) % ORDER.length]]);
    this.ctx.toast?.(`Graphics: ${this.preset.name}`);
  }

  // called every frame; steps quality down if the game stays slow
  tick(dt) {
    const w = this.win;
    w.t += dt; w.n++;
    if (w.t < 2.5) return;
    const fps = w.n / w.t;
    w.t = 0; w.n = 0;
    if (this.manual) return;
    if (fps < 34) {
      if (++w.slow < 2) return;
      w.slow = 0;
      const i = ORDER.indexOf(this.preset.key);
      if (i < ORDER.length - 1) {
        this.apply(PRESETS[ORDER[i + 1]]);
        this.ctx.toast?.(`Lowered graphics to ${this.preset.name} for smoother play (Q to change)`);
      } else if (this.dprScale > 0.6) {
        this.dprScale = Math.max(0.6, this.dprScale - 0.15);
        this.apply();
      }
    } else w.slow = 0;
  }
}

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// Objects on this layer (leaf cards, grass, fur shells...) are skipped by the AO pass:
// its normal/depth prepass ignores alpha cut-outs and would turn them into solid quads.
export const FOLIAGE_LAYER = 1;

// Golden-hour grade, applied after tone mapping (display space)
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uStrength: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uStrength; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 g = c;
      g = mix(g, g * g * (3.0 - 2.0 * g), 0.22);                       // gentle S-curve
      float l = dot(g, vec3(0.299, 0.587, 0.114));
      g += vec3(0.035, 0.016, -0.022) * smoothstep(0.35, 1.0, l);        // warm highlights
      g += vec3(-0.006, 0.002, 0.018) * (1.0 - smoothstep(0.0, 0.35, l)); // slightly cool shadows
      g = mix(vec3(l), g, 1.07);                                         // a touch more colour
      vec2 d = vUv - 0.5;
      g *= 1.0 - dot(d, d) * 0.6;                                        // vignette
      gl_FragColor = vec4(mix(c, clamp(g, 0.0, 1.0), uStrength), 1.0);
    }`,
};

export function makePost(renderer, scene, camera, { low = false } = {}) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: low ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const aoCam = camera.clone();
  let gtao = null;
  if (!low) {
    gtao = new GTAOPass(scene, aoCam, Math.ceil(size.x / 2), Math.ceil(size.y / 2));
    // AO at half resolution: it is soft anyway, and full-res cost 4x the whole frame on an RTX 4060
    const setFull = gtao.setSize.bind(gtao);
    gtao.setSize = (w, h) => setFull(Math.ceil(w / 2), Math.ceil(h / 2));
    gtao.updateGtaoMaterial({ radius: 0.5, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 8, distanceFallOff: 1 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: 8 });
    gtao.blendIntensity = 0.85;
    composer.addPass(gtao);
  }
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  camera.layers.enable(FOLIAGE_LAYER);
  return {
    composer, gtao, grade, enabled: true,
    render() {
      if (!this.enabled) { renderer.render(scene, camera); return; }
      aoCam.copy(camera);
      aoCam.layers.set(0);
      composer.render();
    },
    setSize(w, h) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); },
  };
}

// Pip's face: a dark glass visor on the head, with eyes and mouth drawn by signed-distance functions.
// Everything is a blend of a few numbers, so any expression can morph into any other and stays crisp at any size.
import * as THREE from 'three';

export const VISOR = { cx: 0, cy: 0.008, hw: 0.222, hh: 0.152, r: 0.118 };

/** Target values per mood. Missing keys fall back to `neutral`. */
export const FACE_MOODS = {
  neutral: { open: 1, smile: 0, angry: 0, sad: 0, wide: 0, tint: 0, curve: 0.38, mouthOpen: 0, mouthW: 0.62, blush: 0 },
  greet: { open: 1.04, smile: 0.0, wide: 0.15, curve: 0.95, mouthOpen: 0.55, mouthW: 0.8, blush: 0.45 },
  happy: { open: 1, smile: 1, curve: 1, mouthOpen: 0.95, mouthW: 1, blush: 1 },
  content: { open: 1, smile: 0.85, curve: 0.9, mouthOpen: 0.0, mouthW: 0.8, blush: 0.7 },
  angry1: { open: 0.84, angry: 0.2, sad: 0.5, tint: 0.04, curve: -0.5, mouthOpen: 0, mouthW: 0.46 },
  angry2: { open: 0.9, angry: 0.55, tint: 0.15, curve: -0.6, mouthOpen: 0, mouthW: 0.42 },
  angry3: { open: 0.94, angry: 0.75, tint: 0.34, curve: -0.8, mouthOpen: 0.15, mouthW: 0.66 },
  angry4: { open: 0.96, angry: 0.9, tint: 0.58, curve: -0.92, mouthOpen: 0.45, mouthW: 0.82 },
  angry5: { open: 1.0, angry: 1, wide: 0.12, tint: 0.82, curve: -1, mouthOpen: 0.75, mouthW: 0.95 },
  angry6: { open: 1.0, angry: 1, wide: 0.28, tint: 1, curve: -1, mouthOpen: 1, mouthW: 1.08 },
  relief: { open: 0.5, smile: 0.5, curve: 0.75, mouthOpen: 0.3, mouthW: 0.5, blush: 0.6 },
  rest: { open: 0.06, smile: 0, curve: 0.5, mouthOpen: 0, mouthW: 0.55, blush: 0.3 },
  sad: { open: 0.86, sad: 0.9, curve: -0.7, mouthOpen: 0, mouthW: 0.55 },
  surprised: { open: 1.12, wide: 1, curve: 0, mouthOpen: 0.85, mouthW: 0.36 },
  calm: { open: 0.1, smile: 0, curve: 0.55, mouthOpen: 0, mouthW: 0.6, blush: 0.35 },
  sleepy: { open: 0.45, sad: 0.25, curve: 0.1, mouthOpen: 0, mouthW: 0.45 }
};

export function faceTarget(mood) {
  return { ...FACE_MOODS.neutral, ...(FACE_MOODS[mood] || {}) };
}

const HEAD_PARS = /* glsl */`
varying vec3 vObjPos;
varying vec3 vBevelX;
varying vec3 vBevelY;
uniform vec4 uEye;        // open, smile, angry, sad
uniform vec4 uEye2;       // wide, lookX, lookY, tint
uniform vec4 uMouth;      // curve, open, width, blush
uniform vec3 uEyeColor;
uniform vec3 uAngryColor;
uniform vec3 uVisorColor;
uniform vec3 uBezelColor;
uniform float uFacePower;

float pipRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float pipVisor(vec2 p) {
  return pipRoundBox(p, vec2(${VISOR.hw.toFixed(4)}, ${VISOR.hh.toFixed(4)}), ${VISOR.r.toFixed(4)});
}
float pipEye(vec2 p, float side) {
  float open = uEye.x; float smile = uEye.y; float angry = uEye.z; float sad = uEye.w; float wide = uEye2.x;
  vec2 c = vec2(side * 0.088, 0.024) + uEye2.yz * vec2(0.017, 0.012);
  vec2 q = p - c;
  float w = mix(0.0275, 0.034, wide);
  float h = mix(0.0445, 0.05, wide);
  w = mix(w, 0.037, smile);
  h = mix(h, 0.038, smile);
  float closed = 1.0 - smoothstep(0.0, 0.35, open);
  h = max(h * clamp(open, 0.0, 1.3), 0.0052);
  w = mix(w, 0.033, closed);
  float d = pipRoundBox(q, vec2(w, h), min(w, h));
  // smiling eyes: carve the lower part away with a circle, which leaves an arch
  float carve = -(length(q - vec2(0.0, -0.034)) - 0.0475);
  d = mix(d, max(d, carve), smile * (1.0 - closed));
  // lids: a slanted cut. Angry drops the inner corner, sad drops the outer one.
  float k = angry * 1.15 - sad * 0.95;
  float amount = max(angry, sad);
  float lineY = h * (1.0 - 0.62 * amount) + k * (q.x * side);
  float lid = (q.y - lineY) / sqrt(1.0 + k * k);
  d = max(d, mix(-1.0, lid, step(0.001, amount)));
  return d;
}
float pipMouth(vec2 p) {
  float curve = uMouth.x; float open = uMouth.y; float width = uMouth.z;
  vec2 q = p - vec2(0.0, -0.066);
  float w = 0.036 * width;
  float x = clamp(q.x, -w, w);
  float arc = 1.0 - (x / w) * (x / w);
  float a = abs(curve) * 0.021;
  float o = open * 0.036;
  float t = smoothstep(-0.25, 0.25, curve);
  float top = mix((a + o) * arc, -0.25 * a * arc, t);
  float bot = mix(0.25 * a * arc, -(a + o) * arc, t);
  float mid = 0.5 * (top + bot);
  float hf = 0.5 * (top - bot);
  float dy = abs(q.y - mid) - hf;
  float dx = abs(q.x) - w;
  float d = length(max(vec2(dx, dy), 0.0)) + min(max(dx, dy), 0.0);
  return d - 0.0062;
}
`;

const HEAD_COLOR = /* glsl */`
#include <color_fragment>
vec2 pipP = vObjPos.xy - vec2(${VISOR.cx.toFixed(4)}, ${VISOR.cy.toFixed(4)});
float pipD = pipVisor(pipP);
float pipFront = smoothstep(0.02, 0.09, vObjPos.z);
float pipAA = max(fwidth(pipP.x), fwidth(pipP.y)) * 1.1 + 1e-5;
float pipMask = (1.0 - smoothstep(-pipAA, pipAA, pipD)) * pipFront;
float pipBezel = (1.0 - smoothstep(0.0, pipAA * 1.5, abs(pipD - 0.0075) - 0.0058)) * pipFront;
float pipEdge = exp(-pow(pipD / 0.0065, 2.0)) * pipFront;
vec2 pipGrad = vec2(
  pipVisor(pipP + vec2(0.002, 0.0)) - pipVisor(pipP - vec2(0.002, 0.0)),
  pipVisor(pipP + vec2(0.0, 0.002)) - pipVisor(pipP - vec2(0.0, 0.002))) / 0.004;
float pipEyes = min(pipEye(pipP, -1.0), pipEye(pipP, 1.0));
float pipMth = pipMouth(pipP);
float pipEyeFill = 1.0 - smoothstep(-pipAA, pipAA, pipEyes);
float pipMouthFill = 1.0 - smoothstep(-pipAA, pipAA, pipMth);
float pipGlow = exp(-max(pipEyes, 0.0) * 62.0) * 0.26 + exp(-max(pipMth, 0.0) * 85.0) * 0.15;
vec3 pipInk = mix(uEyeColor, uAngryColor, uEye2.w);
float pipShade = mix(0.86, 1.08, smoothstep(-0.03, 0.07, pipP.y));
vec3 pipEm = pipInk * (pipEyeFill * pipShade + pipMouthFill * 0.9 + pipGlow) * uFacePower;
vec2 pipB = vec2(abs(pipP.x) - 0.146, pipP.y + 0.034) / vec2(0.04, 0.024);
pipEm += vec3(1.0, 0.33, 0.40) * uMouth.w * exp(-dot(pipB, pipB) * 1.6) * 0.42 * uFacePower;
pipEm *= pipMask;
vec3 pipGlass = uVisorColor * mix(0.75, 1.3, smoothstep(-0.16, 0.16, pipP.y));
diffuseColor.rgb = mix(diffuseColor.rgb, uBezelColor, pipBezel);
diffuseColor.rgb = mix(diffuseColor.rgb, pipGlass, pipMask);
`;

/** Turns a physical material into Pip's head material. Returns the uniforms to animate. */
export function makeHeadMaterial(base) {
  const uniforms = {
    uEye: { value: new THREE.Vector4(1, 0, 0, 0) },
    uEye2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uMouth: { value: new THREE.Vector4(0.4, 0, 0.62, 0) },
    uEyeColor: { value: new THREE.Color(1.0, 0.9, 0.74) },
    uAngryColor: { value: new THREE.Color(1.0, 0.26, 0.14) },
    uVisorColor: { value: new THREE.Color(0x1b1418) },
    uBezelColor: { value: new THREE.Color(0xa99c8f) },
    uFacePower: { value: 1.55 }
  };
  const mat = base;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\nvarying vec3 vBevelX;\nvarying vec3 vBevelY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;\nvBevelX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));\nvBevelY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD_PARS}`)
      .replace('#include <color_fragment>', HEAD_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.55, pipBezel);\nroughnessFactor = mix(roughnessFactor, 0.07, pipMask);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (vBevelX * pipGrad.x + vBevelY * pipGrad.y) * pipEdge * 0.55);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += pipEm;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = mix(material.clearcoat, 1.0, pipMask);\nmaterial.clearcoatRoughness = mix(material.clearcoatRoughness, 0.035, pipMask);\n#endif');
  };
  mat.customProgramCacheKey = () => 'pip-head-v1';
  return { material: mat, uniforms };
}

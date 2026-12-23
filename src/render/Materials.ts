import * as THREE from 'three';

/**
 * THE VISUAL LANGUAGE, in one file.
 *
 * Blender exports only material NAMES (hull_white, chitin, seam_cyan ...).
 * Every model is re-skinned here at load time, so the player ship, enemies,
 * boss and props share one set of surfaces and can never drift apart.
 *
 * Emissive surfaces are MeshBasicMaterial with HDR colour (values > 1): that is
 * what the bloom pass picks up, so "glows" is a property of the material, not
 * of a separate light.
 */

// Procedural panel lines in OBJECT space, so plating stays glued to the hull as
// it moves, with no UVs and no textures to load.
const panelChunk = /* glsl */ `
  float pHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 17351.37); }
  float panelLines(vec3 op, float scale, out float cellTint) {
    vec2 p = op.xy * scale;
    // brick layout: alternate rows offset, cells of varied width
    float row = floor(p.y);
    p.x += pHash(vec2(row, 3.1)) * 3.0;
    float w = 0.9 + pHash(vec2(row, 7.7)) * 1.6;
    vec2 c = vec2(floor(p.x / w), row);
    vec2 f = vec2(fract(p.x / w) * w, fract(p.y));
    cellTint = pHash(c) - 0.5;
    float e = min(min(f.x, w - f.x), min(f.y, 1.0 - f.y));
    return 1.0 - smoothstep(0.0, 0.035, e);
  }
`;

function panelled(mat: THREE.MeshStandardMaterial, scale: number, depth: number) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos;\n' + panelChunk)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        float tint1, tint2;
        float l1 = panelLines(vObjPos, ${scale.toFixed(2)}, tint1);
        float l2 = panelLines(vObjPos.yxz * vec3(1.0, 1.0, 1.0) + 7.0, ${(scale * 2.3).toFixed(2)}, tint2) * 0.5;
        float lines = max(l1, l2);
        diffuseColor.rgb *= 1.0 + tint1 * 0.07;
        diffuseColor.rgb *= 1.0 - lines * ${depth.toFixed(2)};
      `)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        #include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + lines * 0.25 + tint1 * 0.08, 0.04, 1.0);
      `);
  };
  mat.customProgramCacheKey = () => `panel-${scale}-${depth}`;
  return mat;
}

function hdr(hex: number, k: number) {
  return new THREE.Color(hex).multiplyScalar(k);
}

/**
 * Living energy core: swirling plasma with a hot centre and a bright fresnel
 * rim, so an eye or reactor reads as a glowing sphere, not a flat disc.
 * `color` stays a THREE.Color uniform so game code can pulse it.
 */
export const plasmaTime = { value: 0 };

/**
 * One moving point light, for living skin only: the anglerfish's lure. A real
 * three.js light would make every shader in the game compile again; this is two
 * shared uniforms that cost nothing while the strength (w) is 0.
 * uLamp.xyz is in VIEW space (Darkness.ts converts it every frame).
 */
export const lamp = { uLamp: { value: new THREE.Vector4(0, 0, 0, 0) }, uLampColor: { value: new THREE.Color(0xffffff) } };
const lampHead = /* glsl */ `uniform vec4 uLamp; uniform vec3 uLampColor;`;
/** `skin` is the surface colour, `ao` how open it is, `gloss` how sharp the wet highlight is. */
const lampLight = (ao: string, gloss: string, wet: string) => /* glsl */ `
  if (uLamp.w > 0.001) {
    vec3 lv = uLamp.xyz + vViewPosition;
    float ld = length(lv); lv /= ld;
    float fall = uLamp.w / (1.0 + ld * ld * 0.055);
    // a soft wrap, so the light creeps a little round the folds
    float nl = saturate((dot(normal, lv) + 0.18) / 1.18);
    float open = ${ao};
    vec3 hv = normalize(lv + normalize(vViewPosition));
    float sp = pow(saturate(dot(normal, hv)), ${gloss}) * ${wet};
    totalEmissiveRadiance += uLampColor * fall * open * nl * (diffuseColor.rgb + sp);
  }`;

function plasma(hex: number) {
  const color = new THREE.Color(hex).multiplyScalar(4);
  const m = new THREE.ShaderMaterial({
    uniforms: { color: { value: color }, uTime: plasmaTime },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform vec3 color; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float h(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
      float n3(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        float facing = max(0.0, dot(normalize(vN), normalize(vV)));
        vec3 p = vP * 3.0;
        float t = uTime;
        float sw = n3(p + vec3(t * 0.7, -t * 0.4, t * 0.3)) * 0.6 + n3(p * 2.3 - vec3(t * 0.9)) * 0.4;
        float veins = smoothstep(0.42, 0.5, sw) - smoothstep(0.5, 0.6, sw);
        vec3 c = color * (0.35 + sw * 0.6);
        c += color * veins * 1.2;
        c += vec3(1.0, 0.9, 0.95) * pow(facing, 6.0) * 2.2;        // white-hot centre
        c += color * pow(1.0 - facing, 2.5) * 1.6;                  // rim
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  (m as any).color = color;
  (m as any).isPlasma = true;
  return m;
}


/**
 * Play-plane asteroids are OBSTACLES, so they must not look like the scenery
 * belts behind them: lava-hot cracks glow through a scorched crust, and the
 * glow pulses slowly. Background rocks stay plain, dim and fogged.
 */
export function moltenRock() {
  const m = new THREE.MeshStandardMaterial({ color: 0x5a4a48, roughness: 0.85, metalness: 0.05, flatShading: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = plasmaTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; uniform float uTime;
        float rh(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        float rn(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float n = rn(vRockPos * 2.6) * 0.65 + rn(vRockPos * 5.7) * 0.35;
        float crack = 1.0 - smoothstep(0.0, 0.045, abs(n - 0.5));
        float pulse = 0.75 + 0.25 * sin(uTime * 2.2 + vRockPos.x * 3.0);
        totalEmissiveRadiance += vec3(1.0, 0.36, 0.08) * crack * 2.8 * pulse;
        diffuseColor.rgb *= 1.0 - crack * 0.6;`);
  };
  m.customProgramCacheKey = () => 'molten-rock';
  return m;
}

/** Fine parallel grooves along object-space Y (rings round pipes, ribs across torsos). */
function ribbed<T extends THREE.MeshStandardMaterial>(m: T, freq: number, depth: number): T {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRibPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRibPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRibPos;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float rib = sin(vRibPos.y * ${freq.toFixed(1)} + sin(vRibPos.x * 1.7) * 0.6);
        float groove = smoothstep(0.55, 1.0, -rib);
        diffuseColor.rgb *= 1.0 - groove * ${depth.toFixed(2)};`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + groove * 0.35, 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => `ribbed-${freq}-${depth}-${m.type}`;
  return m;
}

// ================================================================ living tissue
/**
 * The living sector's creatures (tools/blender/living.py). Their meshes are one
 * fused skin with no bones: ALL the motion is here, in the vertex shader, driven
 * by what the modeller painted on each vertex:
 *
 *   color.r openness   color.g thinness   color.b glow   color.a flex (loose tip = 1)
 *   uv.x    tint (body colour -> tip colour)             uv.y    phase
 *
 * The eyes run the same motion, so a ball stays seated on its waving stalk.
 */
export interface LivingLook {
  deep: number; body: number; tip: number; glow: number;
  /** sway: loose parts wave. swim: the whole body ripples. squeeze: jellyfish pump. breathe: slow swell. */
  sway: number; swim: number; squeeze: number; breathe: number;
}
export const LIVING: Record<'gazer' | 'slug' | 'bell' | 'eel' | 'polyp' | 'lairPolyp' | 'angler' | 'lure', LivingLook> = {
  gazer: { deep: 0x2c0d3e, body: 0x9c3450, tip: 0xf08a48, glow: 0xc8ff3a, sway: 0.2, swim: 0, squeeze: 0, breathe: 0.03 },
  slug: { deep: 0x1c0e4a, body: 0x6a2f8e, tip: 0xf0603c, glow: 0xffb02a, sway: 0.16, swim: 0.17, squeeze: 0, breathe: 0.012 },
  bell: { deep: 0x4a0f3c, body: 0xc8405a, tip: 0xf7a070, glow: 0xffc04a, sway: 0.24, swim: 0, squeeze: 0.2, breathe: 0 },
  eel: { deep: 0x0c2a4a, body: 0x1f6f86, tip: 0xff6a4a, glow: 0xd8ff5a, sway: 0.12, swim: 0.2, squeeze: 0, breathe: 0 },
  polyp: { deep: 0x1e3a10, body: 0x5a7f1c, tip: 0xc4e04a, glow: 0xffd05a, sway: 0.1, swim: 0, squeeze: 0, breathe: 0.02 },
  // what grows in the guardian's lair: dusky, so nothing in there outshines her
  lairPolyp: { deep: 0x160c2c, body: 0x3a2458, tip: 0x6c4a78, glow: 0x3f8f8a, sway: 0.1, swim: 0, squeeze: 0, breathe: 0.02 },
  // the guardian: near-black skin that only shows its colours when her own light falls on it
  angler: { deep: 0x120a26, body: 0x4a2650, tip: 0xc8503c, glow: 0x9dffb0, sway: 0.3, swim: 0, squeeze: 0, breathe: 0.03 },
  lure: { deep: 0x241238, body: 0x6a3a5c, tip: 0xffd9a0, glow: 0xe6ffb0, sway: 0.3, swim: 0, squeeze: 0, breathe: 0 },
};

const livingMotion = /* glsl */ `
  attribute vec4 color;
  uniform float uTime; uniform float uSeed; uniform vec4 uMove;
  varying vec4 vSkin; varying vec2 vTone; varying vec3 vObj; varying vec3 vObjN;
  // one swim stroke: a quick squeeze, then a long glide open
  float stroke(float t) { float f = fract(t); return smoothstep(0.0, 0.22, f) * (1.0 - smoothstep(0.22, 1.0, f)); }
  vec3 livingMove(vec3 p, vec3 n) {
    float t = uTime + uSeed * 17.0, f = color.a, ph = uv.y * 6.283;
    // loose parts wave, and the wave travels outward along them (tips lag their base)
    float lag = t * 2.1 + ph - f * 2.6;
    p += uMove.x * f * vec3(sin(lag * 0.83 + 1.3) * 0.7, sin(lag), cos(lag * 0.71 + ph) * 0.8);
    // the whole body ripples from the head back
    p.y += uMove.y * sin(t * 3.4 - p.x * 1.9) * (0.45 + 0.35 * abs(p.x));
    // pump: the hem draws in and the whole bell stretches forward; the arms lag behind it
    float s = stroke(t * 0.62 - f * 0.16) * uMove.z;
    float hem = smoothstep(-1.1, 0.35, p.x) * (1.0 - smoothstep(0.5, 1.6, p.x) * 0.6);
    p.yz *= 1.0 - s * 1.6 * hem;
    p.x -= s * (0.9 * (1.0 - hem) + 0.2);
    // breathing
    p += n * uMove.w * (0.5 + 0.5 * sin(t * 1.7 + p.y * 1.5)) * (1.0 - f);
    return p;
  }`;

function livingUniforms(l: LivingLook) {
  return { uTime: plasmaTime, uSeed: { value: Math.random() }, uFlare: { value: 0 }, uMove: { value: new THREE.Vector4(l.sway, l.swim, l.squeeze, l.breathe) } };
}

/** The swim stroke of a `squeeze` creature, 0..1, matching the shader: 1 = mid-squeeze. */
export function livingStroke(seed: number) {
  const f = ((plasmaTime.value + seed * 17) * 0.62) % 1;
  const sm = THREE.MathUtils.smoothstep;
  return sm(f, 0, 0.22) * (1 - sm(f, 0.22, 1));
}

/** Wet, translucent skin: light glows through the thin parts, creases go deep, spots shimmer. */
export function living(l: LivingLook) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.48, metalness: 0, clearcoat: 0.75, clearcoatRoughness: 0.3, envMapIntensity: 0.65,
  });
  const u = {
    ...livingUniforms(l),
    uDeep: { value: new THREE.Color(l.deep) }, uBody: { value: new THREE.Color(l.body) },
    uTip: { value: new THREE.Color(l.tip) }, uLit: { value: new THREE.Color(l.glow) },
    ...lamp,
  };
  m.userData.living = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + livingMotion)
      .replace('#include <begin_vertex>', `vec3 transformed = livingMove(position, normal);
        vSkin = color; vTone = uv; vObj = position; vObjN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vSkin; varying vec2 vTone; varying vec3 vObj; varying vec3 vObjN;
        uniform float uTime; uniform float uSeed; uniform float uFlare; uniform vec3 uDeep; uniform vec3 uBody; uniform vec3 uTip; uniform vec3 uLit;
        ${lampHead}
        float lh(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        float ln(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        uniform mat3 normalMatrix;
        vec3 lnSlope(vec3 p) {
          vec3 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
          float a = lh(i), b = lh(i + vec3(1,0,0)), c = lh(i + vec3(0,1,0)), d = lh(i + vec3(1,1,0));
          float e = lh(i + vec3(0,0,1)), g = lh(i + vec3(1,0,1)), h = lh(i + vec3(0,1,1)), k = lh(i + vec3(1,1,1));
          return du * vec3(
            mix(mix(b - a, d - c, u.y), mix(g - e, k - h, u.y), u.z),
            mix(mix(c - a, d - b, u.x), mix(h - e, k - g, u.x), u.z),
            mix(mix(e - a, g - b, u.x), mix(h - c, k - d, u.x), u.y));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float mott = ln(vObj * 3.1) * 0.65 + ln(vObj * 8.3) * 0.35;
        // colour spots, as on an octopus: they swell and shrink in slow patches
        float puff = 0.62 + 0.07 * sin(uTime * 1.1 + uSeed * 30.0 + vObj.x * 2.0 + vObj.y * 1.4);
        float spot = smoothstep(puff, puff + 0.07, ln(vObj * 7.0 + 11.0));
        float belly = smoothstep(0.5, -0.9, vObjN.y);
        vec3 skin = mix(uBody, uDeep, smoothstep(0.35, 0.75, mott) * 0.55 + belly * 0.3);
        skin = mix(skin, uDeep * 0.8, spot * 0.75 * (1.0 - vTone.x * 0.7));
        skin = mix(skin, uTip, smoothstep(0.2, 1.0, vTone.x) * (0.8 + 0.2 * mott));
        // creases hold saturated, dark colour: never grey
        skin *= mix(uDeep * 1.2 + 0.05, vec3(1.0), smoothstep(0.1, 0.8, vSkin.r));
        diffuseColor.rgb = skin;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // pebbled, pored skin; fades out before the pebbles get smaller than a few pixels.
          // The noise hands back its own slope, so this is smooth at any size (no screen-space blocks).
          float px = length(fwidth(vObj));
          vec3 gr = lnSlope(vObj * 13.0) * (0.585 * (1.0 - smoothstep(0.025, 0.06, px)))
                  + lnSlope(vObj * 5.0 + 3.0) * (0.4 * (1.0 - smoothstep(0.07, 0.15, px)));
          vec3 on = normalize(vObjN);
          normal = normalize(normal - normalMatrix * (gr - on * dot(gr, on)) / max(length(normalMatrix[0]), 1e-6));
        }`)
      .replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n clearcoatNormal = normalize(mix(clearcoatNormal, normal, 0.6));')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float face = saturate(dot(normal, normalize(vViewPosition)));
        float edge = pow(1.0 - face, 2.2);
        // light coming THROUGH: thin parts and silhouettes glow with their own colour
        vec3 through = mix(uBody, uTip, 0.35 + 0.65 * vTone.x);
        totalEmissiveRadiance += through * through * (vSkin.g * 0.1 + edge * (0.25 + vSkin.g * 0.45));
        // living light: a slow wave of it runs through the body
        float beat = 0.55 + 0.45 * sin(uTime * 2.3 + uSeed * 40.0 - vObj.x * 1.6 - vTone.y * 6.283);
        totalEmissiveRadiance += uLit * pow(vSkin.b, 3.0) * (1.5 * beat + uFlare * 3.0) * (0.25 + 0.75 * face);
        ${lampLight('smoothstep(0.05, 0.75, vSkin.r)', '38.0', '0.55')}`);
  };
  m.customProgramCacheKey = () => 'living-skin';
  return m;
}

/**
 * A wet eye with a lid. The iris is painted around `gaze` (object space), so
 * game code can make every eye of a creature look at the ship by setting one
 * vector: material.userData.living.uGaze.
 */
export function livingEye(l: LivingLook, milky = false, slit = false) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.3 });
  const u = {
    ...livingUniforms(l), uGaze: { value: new THREE.Vector3(-0.62, 0.05, 0.78).normalize() },
    uBody: { value: new THREE.Color(l.body) }, uDeep: { value: new THREE.Color(l.deep) }, uLit: { value: new THREE.Color(l.glow) },
    ...lamp, uMilky: { value: milky ? 1 : 0 }, uSlit: { value: slit ? 1 : 0 },
  };
  m.userData.living = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + livingMotion)
      .replace('#include <begin_vertex>', `vec3 transformed = livingMove(position, vec3(0.0));
        vSkin = color; vTone = uv; vObj = position; vObjN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vSkin; varying vec2 vTone; varying vec3 vObj; varying vec3 vObjN;
        uniform float uTime; uniform float uSeed; uniform float uFlare; uniform vec3 uGaze; uniform vec3 uBody; uniform vec3 uDeep; uniform vec3 uLit; uniform float uMilky; uniform float uSlit;
        ${lampHead}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 on = normalize(vObjN);
        // each eye drifts a little on its own, and twitches
        float ph = vTone.y * 40.0 + uSeed * 9.0;
        vec3 g = normalize(uGaze + 0.13 * vec3(sin(uTime * 0.9 + ph), cos(uTime * 0.7 + ph), 0.0));
        float a = acos(clamp(dot(on, g), -1.0, 1.0));
        vec3 side = normalize(cross(g, vec3(0.0, 1.0, 0.0)));
        float ang = atan(dot(on, cross(side, g)), dot(on, side));
        float fib = 0.72 + 0.28 * sin(ang * 23.0 + sin(ang * 7.0) * 2.0);
        float w = fwidth(a) + 0.01;
        float iris = 1.0 - smoothstep(0.74 - w, 0.74 + w, a);
        float pupil = 1.0 - smoothstep(0.33 - w, 0.33 + w, mix(a, length(vec2(dot(on, side) * 3.4, dot(on, cross(side, g)) * 0.62)), uSlit) + 0.2 * uFlare + 0.03 * sin(uTime * 1.3 + ph));
        vec3 white = mix(vec3(0.95, 0.86, 0.72), uBody, smoothstep(0.8, 1.7, a) * 0.75);
        vec3 ring = mix(uLit, vec3(1.0, 0.45, 0.08), smoothstep(0.3, 0.72, a)) * fib;
        ring *= 1.0 - 0.75 * smoothstep(0.62, 0.74, a);
        vec3 eye = mix(white, ring, iris) * (1.0 - pupil * 0.98);
        // blind, clouded eyes: a pale film over everything, the pupil a grey ghost under it
        vec3 film = mix(vec3(0.3, 0.42, 0.34), vec3(0.62, 0.66, 0.46), smoothstep(0.25, 0.62, a)) * (0.7 + 0.3 * fib);
        film *= 1.0 - 0.8 * smoothstep(0.03, 0.0, abs(a - 0.7));                 // a dark ring round the iris
        film = mix(vec3(0.05, 0.08, 0.07), film, smoothstep(0.12, 0.34, a));      // the ghost of a pupil
        film = mix(film, vec3(0.5, 0.36, 0.3), smoothstep(0.7, 1.0, a) * 0.8);
        film = mix(film, uDeep, smoothstep(1.0, 1.45, a) * 0.9);
        eye = mix(eye, film, uMilky);
        // the lid: rests a little low (heavy, watching), and blinks now and then
        float bt = fract(uTime * 0.21 + vTone.y * 3.7 + uSeed);
        float blink = smoothstep(0.0, 0.018, bt) * (1.0 - smoothstep(0.03, 0.055, bt));
        float lidAt = mix(0.62, -1.05, blink);
        float lid = smoothstep(lidAt - 0.03, lidAt + 0.03, on.y);
        diffuseColor.rgb = mix(eye, mix(uBody, uDeep, 0.35), lid);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += ring * iris * (1.0 - pupil) * (1.0 - lid) * (0.55 + uFlare * 2.2) * (1.0 - uMilky * 0.94);
        ${lampLight('1.0', '240.0', '3.0')}`);
  };
  m.customProgramCacheKey = () => 'living-eye';
  return m;
}

/** Deep-sea teeth: glass. Dark and stained at the gum, clear along the length, lit edges. u = root -> tip. */
export function fangGlass() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.2 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lamp);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLen = uv.x;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vLen;\n${lampHead}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(vec3(0.16, 0.05, 0.06), vec3(0.52, 0.5, 0.36), smoothstep(0.02, 0.3, vLen));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.92, 0.84), smoothstep(0.3, 1.0, vLen));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // light runs down the inside of the glass and leaves at the edges and the tip
        float rimT = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.0);
        ${lampLight('1.0', '160.0', '2.5')}
        if (uLamp.w > 0.001) totalEmissiveRadiance += uLampColor * uLamp.w * (rimT * 0.28 + 0.1 * vLen) * vLen * diffuseColor.rgb;`);
  };
  m.customProgramCacheKey = () => 'fang-glass';
  return m;
}

// ================================================================ things made of fire
/**
 * Ember Reach's creatures (tools/blender/dragon.py, ember.py): black volcanic
 * hide over something molten. Same painted vertices as `living`, different
 * meaning of glow: here it is lava, and it runs from dull red to yellow-white.
 *
 * uFire is how far the fire has climbed (0 chest .. 1 lips, along uv.y); below 0 = none.
 */
export interface EmberLook extends LivingLook {
  /** The cool light on the edges: what keeps a black creature readable on a dark wall. */
  rim: number;
  /** Size of the cracks' cells (cells per unit) and how bright they are at rest. */
  cell: number; crack: number;
  /** Fine scales per unit (0 = none). */
  scales: number;
}
export const EMBER: Record<'dragon' | 'worm' | 'cinder' | 'magmite' | 'dart' | 'bomb' | 'vent' | 'cone', EmberLook> = {
  dragon: { deep: 0x08070d, body: 0x3a3340, tip: 0x8a6a58, glow: 0xff6a14, rim: 0x7f9cff, cell: 1.5, crack: 0.5, scales: 3.6, sway: 0, swim: 0, squeeze: 0, breathe: 0.03 },
  worm: { deep: 0x120a0a, body: 0x4c3024, tip: 0xa87a50, glow: 0xff7a1a, rim: 0x7486c8, cell: 1.3, crack: 0.8, scales: 0, sway: 0.05, swim: 0, squeeze: 0, breathe: 0.03 },
  cinder: { deep: 0x0a0810, body: 0x3c3644, tip: 0xb08a70, glow: 0xffa02a, rim: 0x9fb4ff, cell: 3.0, crack: 0.9, scales: 0, sway: 0.1, swim: 0, squeeze: 0, breathe: 0.02 },
  magmite: { deep: 0x0a0810, body: 0x443c48, tip: 0xa88670, glow: 0xff8a1c, rim: 0x9fb4ff, cell: 2.6, crack: 0.9, scales: 0, sway: 0.08, swim: 0, squeeze: 0, breathe: 0.03 },
  dart: { deep: 0x0a0810, body: 0x3a3444, tip: 0xc09a7c, glow: 0xffb03a, rim: 0x9fb4ff, cell: 3.0, crack: 0.9, scales: 0, sway: 0.08, swim: 0.1, squeeze: 0, breathe: 0.01 },
  bomb: { deep: 0x0c0810, body: 0x4a3e42, tip: 0xb08468, glow: 0xff7a14, rim: 0x9fb4ff, cell: 2.2, crack: 1.1, scales: 0, sway: 0.03, swim: 0, squeeze: 0, breathe: 0.06 },
  vent: { deep: 0x0c0a10, body: 0x4a4048, tip: 0xb89072, glow: 0xff8a1c, rim: 0x9fb4ff, cell: 2.4, crack: 0.9, scales: 0, sway: 0.08, swim: 0, squeeze: 0, breathe: 0.04 },
  // scenery: cooler than anything that can hurt you
  cone: { deep: 0x100a0c, body: 0x4a322c, tip: 0x6a463a, glow: 0xff5a10, rim: 0x6a4a50, cell: 1.0, crack: 0.5, scales: 0, sway: 0, swim: 0, squeeze: 0, breathe: 0 },
};

const emberNoise = /* glsl */ `
  float lh(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
  float ln(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(lh(i), lh(i + vec3(1,0,0)), f.x), mix(lh(i + vec3(0,1,0)), lh(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(lh(i + vec3(0,0,1)), lh(i + vec3(1,0,1)), f.x), mix(lh(i + vec3(0,1,1)), lh(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // cooling plates: x = distance to the nearest crack, y = which plate, z = distance to its middle (8 cells, not 27)
  vec3 lplate(vec3 p) {
    vec3 b = floor(p); float d1 = 9.0, d2 = 9.0, id = 0.0;
    for (int k = 0; k < 8; k++) {
      vec3 g = b + vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1));
      float h = lh(g);
      float d = length(g + (vec3(h, fract(h * 17.3), fract(h * 57.7)) - 0.5) * 0.62 - p);
      if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
    }
    return vec3(d2 - d1, id, d1);
  }
  // the same, and also the way out from the plate's middle: domed plates with no screen-space derivatives
  vec3 lplateDir(vec3 p, out vec3 away) {
    vec3 b = floor(p); float d1 = 9.0, d2 = 9.0, id = 0.0; away = vec3(0.0);
    for (int k = 0; k < 8; k++) {
      vec3 g = b + vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1));
      float h = lh(g);
      vec3 v = p - g - (vec3(h, fract(h * 17.3), fract(h * 57.7)) - 0.5) * 0.62;
      float d = length(v);
      if (d < d1) { d2 = d1; d1 = d; id = h; away = v; } else if (d < d2) d2 = d;
    }
    return vec3(d2 - d1, id, d1);
  }
  // lava by temperature: dull red, orange, yellow-white
  vec3 lava(vec3 lit, float k) { return lit * mix(vec3(0.75, 0.25, 0.2), vec3(1.0), smoothstep(0.0, 0.7, k)) * k + vec3(1.0, 0.75, 0.35) * smoothstep(0.75, 1.7, k) * k * 0.6; }`;

export function ember(l: EmberLook) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.35, envMapIntensity: 0.9 });
  const u = {
    ...livingUniforms(l), uFire: { value: -1 }, uCrack: { value: new THREE.Vector3(l.cell, l.crack, l.scales) },
    uDeep: { value: new THREE.Color(l.deep) }, uBody: { value: new THREE.Color(l.body) }, uTip: { value: new THREE.Color(l.tip) },
    uLit: { value: new THREE.Color(l.glow) }, uRim: { value: new THREE.Color(l.rim) },
  };
  m.userData.living = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + livingMotion)
      .replace('#include <begin_vertex>', `vec3 transformed = livingMove(position, normal);
        vSkin = color; vTone = vec2(uv.x, 1.0 - uv.y);     // (glTF turns v upside down)
         vObj = position; vObjN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vSkin; varying vec2 vTone; varying vec3 vObj; varying vec3 vObjN;
        uniform float uTime, uSeed, uFlare, uFire; uniform vec3 uCrack; uniform vec3 uDeep, uBody, uTip, uLit, uRim;
        ${emberNoise}
        uniform mat3 normalMatrix;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 pl = lplate(vObj * uCrack.x + (ln(vObj * uCrack.x * 1.3) - 0.5) * 0.5);
        float px = length(fwidth(vObj)) * uCrack.x;
        float wc = max(0.09, px * 1.6);
        float line = 1.0 - smoothstep(wc * 0.25, wc, pl.x);
        float mott = ln(vObj * uCrack.x * 3.3);
        vec3 skin = mix(uBody, uDeep, 0.25 + 0.5 * pl.y - 0.35 * mott);
        skin = mix(skin, uTip, smoothstep(0.15, 1.0, vTone.x) * (0.75 + 0.25 * mott));
        skin *= mix(vec3(0.25), vec3(1.0), smoothstep(0.1, 0.75, vSkin.r)) * (1.0 - line * 0.8);
        skin *= 1.0 - 0.5 * smoothstep(0.2, 0.7, vSkin.b);
        // small overlapping scales inside the plates; they fade out before they get smaller than a few pixels
        vec3 dome = vec3(0.0);
        if (uCrack.z > 0.0) {
          vec3 away;
          vec3 sc = lplateDir(vObj * uCrack.z * vec3(0.8, 1.15, 1.15), away);
          float fine = 1.0 - smoothstep(0.12, 0.34, px / uCrack.x * uCrack.z);
          dome = away * (0.95 * fine * (1.0 - 0.8 * smoothstep(0.1, 0.5, vSkin.b)));
          skin *= 1.0 + (sc.y - 0.5) * 0.35 * fine;
          skin *= mix(1.0, 0.4, (1.0 - smoothstep(0.02, 0.2, sc.x)) * fine);
        }
        diffuseColor.rgb = skin;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 on = normalize(vObjN);
          normal = normalize(normal + normalMatrix * (dome - on * dot(dome, on)) / max(length(normalMatrix[0]), 1e-6));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(0.32 + 0.35 * mott + line * 0.3, 0.0, 1.0);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float face = saturate(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += uRim * pow(1.0 - face, 2.6) * (0.16 + 0.3 * smoothstep(-0.2, 0.9, vObjN.y));
        // heat wanders under the hide: a few cracks open, glow, and cool again
        float wander = smoothstep(0.42, 0.75, ln(vObj * 0.55 + vec3(0.0, -uTime * 0.16, uSeed * 40.0)));
        float hot = line * uCrack.y * (0.12 + 1.3 * wander) * (1.0 - 0.6 * vTone.x);
        // painted lava, slowly churning
        float churn = 0.65 + 0.35 * sin(uTime * 1.9 + uSeed * 40.0 + ln(vObj * 2.4 + uTime * 0.3) * 6.0);
        hot += pow(vSkin.b, 2.0) * (0.75 + 0.5 * churn);
        hot *= 1.0 + uFlare * 0.7;
        // fire on its way up the throat: everything soft lights up as it passes
        float climb = (1.0 - smoothstep(uFire - 0.02, uFire + 0.12, vTone.y)) * step(0.0, uFire) * step(0.02, vTone.y);
        float front = exp(-pow((vTone.y - uFire) * 7.0, 2.0)) * step(0.0, uFire) * step(0.02, vTone.y);
        hot += (climb * 0.7 + front * 1.6) * (vSkin.b * 0.75 + line * 0.35);
        totalEmissiveRadiance += lava(uLit, hot) * 1.9;`);
  };
  m.customProgramCacheKey = () => 'ember-skin';
  return m;
}

/** Wing leather with fire behind it: dark ribs and veins, a burning, ragged edge. uv.x = root .. edge. */
export function emberWing(l: EmberLook) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0, envMapIntensity: 0.5, side: THREE.DoubleSide });
  const u = { ...livingUniforms({ ...l, sway: 0.5, breathe: 0 }), uFire: { value: -1 }, uDeep: { value: new THREE.Color(l.deep) }, uLit: { value: new THREE.Color(l.glow) }, uRim: { value: new THREE.Color(l.rim) } };
  m.userData.living = u;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + livingMotion)
      .replace('#include <begin_vertex>', `vec3 transformed = livingMove(position, normal);
        vSkin = color; vTone = uv; vObj = position; vObjN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vSkin; varying vec2 vTone; varying vec3 vObj; varying vec3 vObjN;
        uniform float uTime, uSeed, uFlare, uFire; uniform vec3 uDeep, uLit, uRim;
        ${emberNoise}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float mott = ln(vObj * 1.1) * 0.65 + ln(vObj * 6.0) * 0.35;
        float rag = 0.955 - 0.16 * pow(ln(vObj * 2.3 + 5.0), 2.0) - 0.05 * ln(vObj * 7.0);
        if (vTone.x > rag) discard;
        float vein = 1.0 - smoothstep(0.015, 0.05 + fwidth(mott) * 1.5, abs(mott - 0.5));
        diffuseColor.rgb = mix(vec3(0.16, 0.03, 0.03), uDeep, 0.35 + 0.4 * mott);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // light from behind, strongest where the skin is stretched thin
        float thin = smoothstep(0.05, 0.75, vTone.x);
        vec3 back = mix(vec3(0.05, 0.006, 0.014), vec3(0.6, 0.085, 0.012), thin * thin * (0.3 + 0.95 * mott));
        totalEmissiveRadiance += back * (1.0 - vein * 0.3) * (0.55 + uFlare * 0.9);
        float burn = smoothstep(0.075, 0.0, rag - vTone.x);
        totalEmissiveRadiance += lava(uLit, burn * (0.75 + 0.35 * sin(uTime * 2.0 + vObj.x * 3.0)) + pow(vSkin.b, 2.0) * 0.5) * 1.3;
        totalEmissiveRadiance += uRim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * 0.1;`);
  };
  m.customProgramCacheKey = () => 'ember-wing';
  return m;
}

/** Horn, claw and tooth: root colour to tip colour along u, with growth rings. */
export function horned(root: number, tip: number) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.25, envMapIntensity: 1.1 });
  const u = { uRoot: { value: new THREE.Color(root) }, uEnd: { value: new THREE.Color(tip) } };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLen = uv.x;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLen; uniform vec3 uRoot, uEnd;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(uRoot, uEnd, smoothstep(0.1, 1.0, vLen)) * (0.86 + 0.14 * sin(vLen * 60.0));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.5, 0.62, 1.0) * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * 0.22;`);
  };
  m.customProgramCacheKey = () => 'horned';
  return m;
}

export type MatFactory = () => THREE.Material;

/** Factories so every model instance can own its materials (hit flashes are per instance). */
export const MATERIALS: Record<string, MatFactory> = {
  hull_white: () => panelled(new THREE.MeshPhysicalMaterial({
    color: 0xd9dce4, roughness: 0.3, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.18,
  }), 3.2, 0.55),
  hull_dark: () => panelled(new THREE.MeshStandardMaterial({
    color: 0x1a1c22, roughness: 0.4, metalness: 0.85,
  }), 4.0, 0.4),
  hull_mid: () => panelled(new THREE.MeshStandardMaterial({
    color: 0x5a5f70, roughness: 0.32, metalness: 0.85,
  }), 4.0, 0.35),
  glass: () => new THREE.MeshPhysicalMaterial({
    color: 0x05070d, roughness: 0.04, metalness: 0.2, clearcoat: 1, iridescence: 0.5,
    iridescenceIOR: 1.6, envMapIntensity: 2.2,
  }),
  chitin: () => new THREE.MeshPhysicalMaterial({
    color: 0x2a1a3c, roughness: 0.42, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.32,
    iridescence: 0.85, iridescenceIOR: 1.45, envMapIntensity: 1.6,
  }),
  chitin_edge: () => new THREE.MeshPhysicalMaterial({
    color: 0x5a3a78, roughness: 0.36, metalness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.28,
    iridescence: 0.6, iridescenceIOR: 1.5, envMapIntensity: 1.4,
  }),
  // ivory horn/fins (lancer): pale, a little waxy, so it reads against dark chitin
  bone: () => new THREE.MeshPhysicalMaterial({
    color: 0xcabca4, roughness: 0.5, metalness: 0.0, clearcoat: 0.35, clearcoatRoughness: 0.4,
    sheen: 0.4, sheenColor: new THREE.Color(0xffe8d0), envMapIntensity: 1.1,
  }),
  // soft living tissue (spore petals and tendrils): sheen + a faint inner glow
  flesh: () => new THREE.MeshPhysicalMaterial({
    color: 0x9a5a72, roughness: 0.55, metalness: 0.0, sheen: 0.8, sheenColor: new THREE.Color(0xff9ac8),
    sheenRoughness: 0.5, emissive: 0x3a0a22, emissiveIntensity: 0.6, envMapIntensity: 1.0,
  }),
  // Giger-style hull: glossy black-gunmetal with fine RIBBING (grooves in object
  // space, so pipes and torsos get the ribbed-hose look from the shader, not greebles)
  biomech: () => ribbed(new THREE.MeshPhysicalMaterial({
    color: 0x111216, roughness: 0.22, metalness: 0.75, clearcoat: 1.0, clearcoatRoughness: 0.1, envMapIntensity: 1.6,
  }), 7, 0.7),
  // aged bone / pewter: skulls, ribs, organ pipes
  bonegrey: () => ribbed(new THREE.MeshPhysicalMaterial({
    color: 0x5f5b52, roughness: 0.42, metalness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3, envMapIntensity: 1.1,
  }), 9, 0.35),
  rock: () => new THREE.MeshStandardMaterial({
    color: 0x3a3646, roughness: 0.95, metalness: 0.05, flatShading: true,
  }),
  gold: () => new THREE.MeshPhysicalMaterial({
    color: 0xffc35a, roughness: 0.2, metalness: 1, clearcoat: 0.5, envMapIntensity: 2.0,
    emissive: 0x5a3500, emissiveIntensity: 0.6,
  }),
  // ---- emissive: HDR colours, picked up by bloom -------------------------------
  seam_cyan: () => new THREE.MeshBasicMaterial({ color: hdr(0x38dcff, 4.5), toneMapped: true }),
  engine_hot: () => new THREE.MeshBasicMaterial({ color: hdr(0xff8a2a, 7) }),
  core: () => plasma(0xff2fa8),
  vent: () => new THREE.MeshBasicMaterial({ color: hdr(0xff8f2a, 2.6) }),
  living_gazer: () => living(LIVING.gazer),
  living_slug: () => living(LIVING.slug),
  living_bell: () => living(LIVING.bell),
  eye_gazer: () => livingEye(LIVING.gazer),
  living_angler: () => living(LIVING.angler),
  living_lure: () => living(LIVING.lure),
  eye_angler: () => livingEye(LIVING.angler, true),
  fang: () => fangGlass(),
  living_eel: () => living(LIVING.eel),
  living_polyp: () => living(LIVING.polyp),
  eye_eel: () => livingEye(LIVING.eel),
  eye_slug: () => livingEye(LIVING.slug),
  ...Object.fromEntries(Object.entries(EMBER).map(([k, l]) => [`ember_${k}`, () => ember(l)])),
  ...Object.fromEntries((['dragon', 'cinder'] as const).map((k) => [`wing_${k}`, () => emberWing(EMBER[k])])),
  ...Object.fromEntries((['dragon', 'cinder', 'magmite', 'dart', 'vent'] as const).map((k) => [`eye_${k}`, () => livingEye({ ...EMBER[k], glow: 0xffd23a, body: 0x2a2028 }, false, true)])),
  horn: () => horned(0x121016, 0xb9a48e),
  tooth: () => horned(0x5a3524, 0xf0dfc0),
  crystal: () => new THREE.MeshBasicMaterial({ color: hdr(0xbfe8ff, 2.0) }),
};

/** Base material name, ignoring Blender's ".001" suffixes. */
export function baseName(name: string) { return name.replace(/\.\d+$/, ''); }

/**
 * Cavern rock, for terrain built in WORLD coordinates (so the noise lines up
 * across chunks). Mottled stone with faint strata, rare glowing veins, and a
 * glowing LIP where the rock meets the flight plane (z ≈ 0): the lip is the
 * collision edge, so you can always read exactly where the wall is.
 */
/**
 * Cave rock. Everything about the surface is procedural and shared by the
 * rock face, the canyon walls, the back wall and the foreground silhouettes,
 * so it all reads as one material:
 *
 *  - fractured plates: a cellular (Voronoi) crack network, bump-mapped so the
 *    cracks catch the light, with fine grain on top
 *  - layered strata, warped, a little lighter/darker per band
 *  - depth: the deeper a surface sits (walls going back, the back wall) the
 *    more it sinks into the sector's fog colour
 *  - mass: the rock face darkens with distance from the tunnel edge (aIn), so
 *    the edges you can hit read clearly and the bulk recedes instead of
 *    filling the screen with a bright slab
 *  - glow: only a soft rim right on the collision edge, plus rare
 *    bioluminescent nodules in the plates near it. (Thin glowing isolines
 *    used to wander across everything and read as stray lines in space.)
 */
/** `molten`: the volcano's rock. Lava shows in the cracks near the edge, and falls down the back wall (which can fade: userData.fade). */
export function caveRock(rock: number, glow: number, back = false, fog = 0x0e1236, fg = false, molten = false) {
  const falls = molten && back;
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rock).multiplyScalar(back ? 0.6 : fg ? 0.35 : 1), roughness: 0.9, metalness: 0.02,
    envMapIntensity: 0.35, transparent: falls,
  });
  const uFade = { value: 1 };
  if (falls) m.userData.fade = uFade;
  const uGlow = { value: new THREE.Color(glow) };
  const uFog = { value: new THREE.Color(fog) };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = plasmaTime;
    shader.uniforms.uGlow = uGlow;
    shader.uniforms.uFog = uFog;
    if (falls) shader.uniforms.uFade = uFade;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; attribute float aLip; attribute float aIn; varying float vLip; varying float vIn;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRockPos = (modelMatrix * vec4(position, 1.0)).xyz - vec3(modelMatrix[3].xy, 0.0); vLip = aLip; vIn = aIn;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; varying float vLip; varying float vIn;
        uniform float uTime; uniform vec3 uGlow; uniform vec3 uFog;${falls ? ' uniform float uFade;' : ''}
        float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        vec2 rh2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
        float rn(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y);
        }
        // cellular: x = edge distance (F2 - F1), y = cell id hash, z = distance to the cell centre
        vec3 cells(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          float d1 = 8.0, d2 = 8.0; vec2 id = vec2(0.0);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y));
            vec2 o = rh2(i + g) * 0.85 + 0.075;
            float d = length(g + o - f);
            if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) { d2 = d; }
          }
          return vec3(d2 - d1, rh(id), d1);
        }
        // the plates are laid out on the face (xy) and run down the walls (z)
        // warped, so the plates are irregular slabs rather than tiles
        vec2 rockUV() {
          vec2 p = vRockPos.xy + vec2(vRockPos.z * 0.6, -vRockPos.z * 0.35);
          p += (vec2(rn(p * 0.23), rn(p * 0.23 + 17.0)) - 0.5) * 2.6;
          return p * vec2(0.36, 0.5);
        }
        float rockH(out vec3 c) {
          vec2 uv = rockUV();
          c = cells(uv);
          vec3 f = cells(uv * 2.7 + 5.0);                                  // fine fractures inside the plates
          float show = smoothstep(0.35, 0.65, rn(uv * 0.7 + 9.0));          // not every border is a crack
          // crack widths never go below about a pixel and a half (else they alias into dotted lines)
          float wc = max(0.05, fwidth(c.x) * 1.5), wf = max(0.04, fwidth(f.x) * 1.5);
          float crack = 1.0 - (1.0 - smoothstep(0.0, wc, c.x)) * (0.55 + 0.45 * show);
          // fine fractures fade out where they'd be smaller than a few pixels
          float fineK = 0.35 * show * (1.0 - smoothstep(0.08, 0.2, fwidth(f.x)));
          float fine = 1.0 - (1.0 - smoothstep(0.0, wf, f.x)) * fineK;
          float grain = rn(vRockPos.xy * 2.3 + vRockPos.z) * 0.6 + rn(vRockPos.xy * 5.1 - vRockPos.z) * 0.2;
          return crack * fine * (0.55 + c.y * 0.3) + grain * 0.2;
        }
        vec3 rockBump(vec3 pos, vec3 n, float h, float k) {
          vec3 sx = dFdx(pos), sy = dFdy(pos);
          vec3 r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * k;
          return normalize(abs(det) * n - grad);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 rc; float rockHt = rockH(rc);
        float crackX = rc.x;
        float deep = clamp((0.5 - vRockPos.z) / 9.0, 0.0, 1.0);
        rc.x = mix(rc.x, 1.0, deep * 0.8);              // cracks fade with depth: the back wall stays calm
        rockHt = mix(rockHt, 0.6, deep * 0.8);
        float band = rn(vec2(vRockPos.y * 0.9 + rn(vRockPos.xy * 0.15) * 3.0, 3.7));
        float tone = 0.72 + rc.y * 0.22 + band * 0.18 + rn(vRockPos.xy * 0.4) * 0.18;
        diffuseColor.rgb *= tone * mix(0.55, 1.0, smoothstep(0.0, max(0.07, fwidth(rc.x) * 1.5), rc.x));   // dark cracks
        diffuseColor.rgb *= mix(1.0, 0.42, smoothstep(0.0, 1.0, vIn));             // the bulk recedes`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = rockBump(-vViewPosition, normal, rockHt, 1.1);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pulse = 0.8 + 0.2 * sin(uTime * 1.6 + vRockPos.x * 0.35 + vRockPos.y * 0.2);
        totalEmissiveRadiance += uGlow * smoothstep(0.55, 1.0, vLip) * 0.45 * pulse;
        // bioluminescent nodules: a few plates near the edge glow softly at their centre
        float near = 1.0 - smoothstep(0.05, 0.4, vIn);
        float nod = step(0.93, rc.y) * (1.0 - smoothstep(0.04, 0.11, rc.z)) * near * step(-1.0, vRockPos.z);
        totalEmissiveRadiance += uGlow * nod * 1.4 * (0.6 + 0.4 * sin(uTime * 2.3 + rc.y * 40.0));
        ${molten && !back ? `
        // lava in the cracks: only some of them, only near the edge, breathing slowly
        float seam = 1.0 - smoothstep(0.0, max(0.045, fwidth(crackX) * 1.5), crackX);
        float where = smoothstep(0.48, 0.72, rn(vRockPos.xy * 0.22 + 3.0)) * (1.0 - smoothstep(0.15, 0.6, vIn)) * (1.0 - deep);
        totalEmissiveRadiance += vec3(1.5, 0.36, 0.04) * seam * where * (0.75 + 0.25 * sin(uTime * 0.9 + vRockPos.x * 0.3));` : ''}`)
      .replace('#include <tonemapping_fragment>', `
        // depth: deeper surfaces and the far bulk sink into the sector's fog
        float sink = clamp((0.5 - vRockPos.z) / 9.0, 0.0, 1.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog * 0.7, clamp(sink * 0.85 + vIn * 0.25, 0.0, 0.92));
        ${falls ? `
        // lava falls: a few slow, wandering streams, dimmer than anything that can hurt you
        vec2 lp = vRockPos.xy;
        float wob = (rn(vec2(lp.x * 0.1, lp.y * 0.13)) - 0.5) * 6.0 + (rn(lp * 0.45) - 0.5) * 1.2;
        float lane = (lp.x + wob) / 11.0, li = floor(lane), lh = rh(vec2(li, 2.3));
        float wide = 0.022 + 0.034 * rh(vec2(li, 8.1)) + 0.02 * rn(vec2(li * 7.0, lp.y * 0.35));
        float off = abs(lane - li - 0.5);
        float stream = (1.0 - smoothstep(wide * 0.55, wide, off)) * step(0.45, lh);
        float halo = (1.0 - smoothstep(0.0, wide * 4.5, off)) * step(0.45, lh);
        if (halo > 0.0) {
        float run = rn(vec2(lp.x * 1.7, lp.y * 0.55 + uTime * 1.1 + li * 9.0)) * 0.6 + rn(vec2(lp.x * 3.6, lp.y * 1.3 + uTime * 1.9)) * 0.4;
        gl_FragColor.rgb += (vec3(0.19, 0.022, 0.003) * (0.3 + run) + vec3(0.17, 0.05, 0.006) * smoothstep(0.55, 0.85, run)) * stream
          + vec3(0.055, 0.009, 0.002) * halo * halo;
        }
        gl_FragColor.a = uFade;` : ''}
        #include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => molten ? `cave-molten-${back}` : 'cave-rock-v2';
  return m;
}

/**
 * The living sector's walls: the inside of something enormous. Same geometry
 * and attributes as caveRock, so the collision edge is exactly as readable.
 * Soft folds run PARALLEL to the tunnel edge (they're drawn from the distance
 * to it), like the layered bands in art/concepts/living/world.png.
 *
 * It breathes: the face swells and sinks. The edge itself (aIn = 0) never
 * moves, because that is the line the ship collides with.
 */
export function caveFlesh(rock: number, glow: number, back = false, fog = 0x1c0a1e, fg = false) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, envMapIntensity: 0.45, transparent: back });
  const u = {
    uTime: plasmaTime, uGlow: { value: new THREE.Color(glow) }, uFog: { value: new THREE.Color(fog) },
    uBody: { value: new THREE.Color(rock).multiplyScalar(fg ? 0.3 : 1) },          // the lip
    uViolet: { value: new THREE.Color(back ? 0x35246e : 0x5c2f9a) },
    uRose: { value: new THREE.Color(back ? 0x54276e : 0x9a3c86) },
    uTeal: { value: new THREE.Color(back ? 0x1c3a66 : 0x2a5a86) },
    ...(back ? { ...lamp, uFade: { value: 1 } } : {}),
  };
  m.userData.fade = (u as { uFade?: { value: number } }).uFade;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; attribute float aLip; attribute float aIn; varying float vLip; varying float vIn; uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRockPos = (modelMatrix * vec4(position, 1.0)).xyz - vec3(modelMatrix[3].xy, 0.0); vLip = aLip; vIn = aIn;
        transformed.z += smoothstep(0.02, 0.4, aIn) * 0.55 * sin(uTime * 1.25 + position.x * 0.32 + position.y * 0.21);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; varying float vLip; varying float vIn;
        ${back ? `uniform float uFade; ${lampHead}` : ''}
        uniform float uTime; uniform vec3 uGlow; uniform vec3 uFog; uniform vec3 uBody; uniform vec3 uViolet; uniform vec3 uRose; uniform vec3 uTeal;
        float rh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rn(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y);
        }
        // x = height of the fold here, y = which fold (hash), z = position across it (0..1)
        vec3 folds() {
          vec2 p = vRockPos.xy;
          float warp = (rn(p * 0.22) - 0.5) * 3.4 + (rn(p * 0.55 + 9.0) - 0.5) * 1.0;
          ${back
            ? 'float q = p.y * 0.42 + p.x * 0.1 + warp * 1.1;'
            : 'float q = vIn * 5.2 + warp * smoothstep(0.0, 0.35, vIn);     // the walls going into the depth stay plain: stripes there show every facet'}
          float id = floor(q), f = q - id;
          return vec3(pow(max(sin(f * 3.14159), 0.0), 0.8), rh(vec2(id, 4.7)), f);
        }
        vec3 fleshBump(vec3 pos, vec3 n, float h, float k) {
          vec3 sx = dFdx(pos), sy = dFdy(pos);
          vec3 r1 = cross(sy, n), r2 = cross(n, sx);
          float det = dot(sx, r1);
          return normalize(abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * k);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 fd = folds();
        float deep = clamp((0.5 - vRockPos.z) / 9.0, 0.0, 1.0);
        float soft = rn(vRockPos.xy * 0.9 + vRockPos.z) * 0.6 + rn(vRockPos.xy * 2.6 - vRockPos.z) * 0.4;
        float px = length(fwidth(vRockPos.xy));
        float wrinkle = rn(vec2(fd.z * 7.0 + fd.y * 30.0, (vRockPos.x + vRockPos.y) * 0.9)) * (1.0 - smoothstep(0.05, 0.14, px)) * fd.x;
        // each fold its own hue: violet, rose or teal; only the edge you fly along is coral
        vec3 col = mix(uViolet, uRose, smoothstep(0.35, 0.6, fd.y));
        col = mix(col, uTeal, smoothstep(0.62, 0.76, fd.y) * (1.0 - smoothstep(0.78, 0.8, fd.y)));
        ${back ? '' : 'col = mix(uBody, col, smoothstep(0.02, 0.26, vIn + max(0.0, -vRockPos.z) * 0.07));'}
        col *= 0.72 + soft * 0.5;
        col *= mix(vec3(0.42, 0.3, 0.56), vec3(1.0), smoothstep(0.0, 0.8, fd.x));
        col *= mix(1.0, 0.3, smoothstep(0.1, 1.0, vIn));          // the bulk recedes
        diffuseColor.rgb = col;
        float ht = fd.x * 0.34 * (1.0 - deep * 0.4) + wrinkle * 0.05 + soft * 0.1;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = fleshBump(-vViewPosition, normal, ht, 1.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float beat = 0.7 + 0.3 * sin(uTime * 1.25 + vRockPos.x * 0.32 + vRockPos.y * 0.21);
        ${back ? '' : 'totalEmissiveRadiance += uGlow * smoothstep(0.5, 1.0, vLip) * 0.42 * beat;'}
        // some folds are lit from inside, and the light travels along them
        float lamp = smoothstep(0.78, 0.8, fd.y) * pow(fd.x, 7.0) * (1.0 - smoothstep(0.1, 0.75, vIn));
        float run = pow(0.5 + 0.5 * sin(vRockPos.x * 0.55 - uTime * 1.5 + fd.y * 50.0), 3.0);
        totalEmissiveRadiance += uGlow * lamp * (0.1 + 0.42 * run) * ${back ? '0.8' : '1.0'};
        ${back ? lampLight('(0.35 + 0.65 * fd.x)', '30.0', '0.35') : ''}
        // light bleeding through thin skin at the silhouettes
        totalEmissiveRadiance += col * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * 0.45;`)
      .replace('#include <tonemapping_fragment>', `
        float sink = clamp((0.5 - vRockPos.z) / 9.0, 0.0, 1.0);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, clamp(${back ? 'sink * 0.62' : 'pow(sink, 0.7) * 0.95'} + vIn * 0.25, 0.0, 0.92));
        ${back ? 'gl_FragColor.a = smoothstep(0.0, 1.0, vLip) * uFade;   // the back wall melts into the sky at the mouth' : ''}
        #include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => `cave-flesh-${back}`;
  return m;
}

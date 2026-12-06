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
export function caveRock(rock: number, glow: number, back = false) {
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(rock).multiplyScalar(back ? 0.45 : 1), roughness: 0.86, metalness: 0.04, flatShading: false,
    envMapIntensity: 0.5,
  });
  const uGlow = { value: new THREE.Color(glow) };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = plasmaTime;
    shader.uniforms.uGlow = uGlow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vRockPos;${back ? '' : '\nattribute float aLip; varying float vLip;'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRockPos = position;${back ? '' : '\nvLip = aLip;'}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockPos; uniform float uTime; uniform vec3 uGlow;${back ? '' : ' varying float vLip;'}
        float rh(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
        float rn(vec3 p) {
          vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float mott = rn(vRockPos * 0.55) * 0.6 + rn(vRockPos * 1.7) * 0.3 + rn(vRockPos * 4.3) * 0.1;
        float strata = 0.5 + 0.5 * sin(vRockPos.y * 1.25 + mott * 5.0);
        diffuseColor.rgb *= (0.6 + mott * 0.65) * (0.85 + strata * 0.22);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float pulse = 0.75 + 0.25 * sin(uTime * 1.6 + vRockPos.x * 0.35 + vRockPos.y * 0.2);
        ${back ? '' : `float lip = smoothstep(0.35, 1.0, vLip);
        totalEmissiveRadiance += uGlow * lip * 0.7 * pulse;`}
        float v = rn(vRockPos * 0.31 + vec3(7.1, 3.3, 1.7));
        float vein = (1.0 - smoothstep(0.0, 0.012, abs(v - 0.5))) * smoothstep(0.62, 0.8, rn(vRockPos * 0.11 + 3.0));
        totalEmissiveRadiance += uGlow * vein * ${back ? '0.6' : '1.3'} * pulse;`);
  };
  m.customProgramCacheKey = () => (back ? 'cave-rock-back' : 'cave-rock');
  return m;
}

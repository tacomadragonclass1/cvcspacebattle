import * as THREE from 'three';
import { textTexture } from './TextTex';
import { Shape, Sprites } from '../fx/Sprites';

/**
 * A letter bubble: soap-film sphere + inner energy glow + a camera-facing
 * letter + a field of motes orbiting inside it.
 *
 * The film shader is ported from Bubble CVC, where it was tuned by eye:
 * ⭐ Fresnel F0 = 0.065 is the number that makes it read as soap. Interference
 *   is only visible in what the film REFLECTS, so colour AND alpha are both
 *   Fresnel-gated — that is also what keeps the middle clear for the letter.
 * ⭐ Colour comes from three wavelengths through the interference equation;
 *   a hue ramp never produces the magentas and golds.
 * ⛔ max(0, x) before every pow(): GLSL pow with a negative base is undefined.
 */
const vert = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewW;
  varying vec3 vPosL;
  void main() {
    vPosL = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewW = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const frag = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewW;
  varying vec3 vPosL;
  uniform float uTime, uPop, uEnergy, uFlash, uDye;
  uniform vec3 uTint;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);
  }
  vec3 thinFilm(float d, float cosT) {
    float opd = 2.0 * 1.33 * d * cosT;
    vec3 phase = 6.28318 * opd / vec3(680.0, 545.0, 445.0);
    return 0.5 + 0.5 * cos(phase);
  }
  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(vViewW);
    float cosT = clamp(abs(dot(N, V)), 0.0, 1.0);
    float fres = 0.065 + 0.935 * pow(max(0.0, 1.0 - cosT), 3.0);

    float drain = 0.5 - vPosL.y * 0.5;
    float flow  = noise(vec2(vPosL.x * 2.1 + uTime * 0.09, vPosL.y * 2.4 - uTime * 0.13));
    float flow2 = noise(vec2(vPosL.z * 3.4 - uTime * 0.06, vPosL.y * 3.0 + uTime * 0.1));
    float d = 180.0 + drain * 560.0 + flow * 330.0 + flow2 * 190.0;
    vec3 film = thinFilm(d, cosT);
    film = mix(vec3(dot(film, vec3(0.33))), film, 1.35);
    vec3 col = film * fres * 2.6;

    // Space environment: cool violet above, deep teal below.
    vec3 R = reflect(-V, N);
    col += mix(vec3(0.04, 0.1, 0.22), vec3(0.55, 0.6, 1.0), smoothstep(-0.7, 0.9, R.y)) * fres * 0.35;

    vec3 L1 = normalize(vec3(-0.45, 0.78, 0.55));
    float spec1 = pow(max(dot(N, normalize(L1 + V)), 0.0), 64.0);
    vec3 L2 = normalize(vec3(0.62, 0.35, 0.72));
    float spec2 = pow(max(dot(N, normalize(L2 + V)), 0.0), 380.0);
    col += vec3(1.0, 0.98, 0.95) * spec1 * 0.6 + vec3(1.0) * spec2 * 1.2;

    float rim = pow(max(0.0, 1.0 - cosT), 4.2);
    // A DYED film, not a coloured ball: keep the bands, tint through them.
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 dyed = mix(col, vec3(lum), 0.4) * uTint * 2.2;
    col = mix(col, dyed, uDye);
    col += mix(vec3(0.8, 0.95, 1.0), uTint, 0.75) * rim * (1.3 + uEnergy * 0.9);

    // Charged with a weapon: energy bands crawl over the surface.
    float bands = pow(max(0.0, sin(vPosL.y * 9.0 - uTime * 6.0 + flow * 4.0)), 8.0);
    col += uTint * bands * uEnergy * 0.9 * (0.4 + fres);

    float alpha = fres * 0.7 + rim * 0.5 + spec1 * 0.45 + spec2 * 0.85 + 0.03 + uEnergy * bands * 0.2;
    col += vec3(1.0) * uFlash * (0.4 + rim);
    alpha += uFlash * 0.3;

    if (uPop > 0.0) {
      float tear = noise(vec2(vPosL.x * 3.6, vPosL.y * 3.6 + vPosL.z * 2.2));
      float tear2 = noise(vec2(vPosL.z * 5.1 + 3.0, vPosL.x * 4.4 - 2.0));
      float thin = tear * 0.65 + tear2 * 0.35 + drain * 0.22;
      float hole = smoothstep(uPop * 1.25 - 0.22, uPop * 1.25 + 0.04, thin);
      alpha *= hole;
      float edge = exp(-pow((thin - uPop * 1.25) * 9.0, 2.0));
      col += mix(vec3(0.9, 0.98, 1.0), film, 0.6) * edge * 1.5;
      alpha += edge * 0.5 * (1.0 - uPop);
    }
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

const glowFrag = /* glsl */ `
  varying vec2 vUv;
  uniform vec3 uColor;
  uniform float uAmt;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float g = exp(-d * d * 3.2) * (1.0 - smoothstep(0.85, 1.0, d));
    gl_FragColor = vec4(uColor * g * uAmt, 1.0);
  }
`;

const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
const planeGeo = new THREE.PlaneGeometry(1, 1);

export const CONSONANT_TINT = new THREE.Color(0.32, 0.62, 1.0);
export const VOWEL_TINT = new THREE.Color(1.0, 0.28, 0.32);

export class BubbleVisual {
  group = new THREE.Group();
  private film: THREE.ShaderMaterial;
  private glow: THREE.ShaderMaterial;
  private letterMat: THREE.MeshBasicMaterial;
  private letterMesh: THREE.Mesh;
  tint = new THREE.Color();
  private seed = Math.random() * 100;
  private motes: { a: number; r: number; s: number; z: number }[] = [];
  energy = 0;
  pop = 0;
  flash = 0;
  /** 0..1 how strongly the letter shows (fades during pops). */
  letterAlpha = 1;

  constructor(public letter: string, public radius: number, tint: THREE.Color) {
    this.tint.copy(tint);
    this.film = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uPop: { value: 0 }, uEnergy: { value: 0 }, uFlash: { value: 0 },
        uDye: { value: 0.75 }, uTint: { value: this.tint },
      },
    });
    this.glow = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: glowFrag, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending, uniforms: { uColor: { value: this.tint }, uAmt: { value: 1 } },
    });
    const glowMesh = new THREE.Mesh(planeGeo, this.glow);
    glowMesh.scale.setScalar(radius * 2.1);
    glowMesh.renderOrder = 10;
    const sphere = new THREE.Mesh(sphereGeo, this.film);
    sphere.scale.setScalar(radius);
    sphere.renderOrder = 11;
    this.letterMat = new THREE.MeshBasicMaterial({
      map: textTexture(letter), transparent: true, depthWrite: false, depthTest: false,
      color: new THREE.Color(0.97, 0.97, 0.97),
    });
    this.letterMesh = new THREE.Mesh(planeGeo, this.letterMat);
    this.letterMesh.scale.setScalar(radius * 1.95);
    this.letterMesh.renderOrder = 12;
    this.letterMesh.position.z = radius * 0.2;
    this.group.add(glowMesh, sphere, this.letterMesh);
    for (let i = 0; i < 9; i++) {
      this.motes.push({ a: Math.random() * 6.28, r: 0.55 + Math.random() * 0.38, s: (0.6 + Math.random()) * (i % 2 ? 1 : -1), z: Math.random() * 2 - 1 });
    }
  }

  setTint(c: THREE.Color, dye = 0.75) {
    this.tint.copy(c);
    this.film.uniforms.uDye.value = dye;
  }

  update(dt: number, time: number, sprites: Sprites) {
    const u = this.film.uniforms;
    u.uTime.value = time + this.seed;
    u.uPop.value = this.pop;
    u.uEnergy.value = this.energy;
    this.flash = Math.max(0, this.flash - dt * 3);
    u.uFlash.value = this.flash;
    const breathe = 1 + Math.sin(time * 2.3 + this.seed) * 0.025;
    this.group.children[1].scale.setScalar(this.radius * breathe * (1 + this.pop * 0.25));
    this.glow.uniforms.uAmt.value = (0.55 + this.energy * 0.35 + this.flash * 0.6) * (1 - this.pop);
    this.letterMat.opacity = this.letterAlpha * (1 - this.pop);
    // Letters must stay upright: only a gentle sway, never a roll that could
    // turn b into d or n into u.
    this.letterMesh.rotation.z = Math.sin(time * 1.3 + this.seed) * 0.04;
    // Motes orbit inside the film.
    const p = this.group.position;
    const c = this.tint;
    const k = (0.8 + this.energy * 0.6) * (1 - this.pop);
    if (k <= 0.01) return;
    for (const m of this.motes) {
      m.a += m.s * dt * (1 + this.energy);
      const r = m.r * this.radius;
      const x = p.x + Math.cos(m.a) * r, y = p.y + Math.sin(m.a) * r * 0.9;
      sprites.push(x, y, p.z + m.z * 0.3, 0.12, 0.12, 0, c.r * 2 * k, c.g * 2 * k, c.b * 2 * k, 0.7, Shape.Orb);
    }
  }

  dispose() {
    this.film.dispose(); this.glow.dispose(); this.letterMat.dispose();
  }
}

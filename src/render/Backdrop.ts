import * as THREE from 'three';
import { Stage } from './Stage';
import { instance } from './Models';
import { SectorDef } from '../data/sectors';
import { Shape, Sprites } from '../fx/Sprites';

/**
 * The world that scrolls past a camera that never moves.
 *
 * Every layer moves left at the same WORLD speed; the perspective camera turns
 * that into parallax by itself (far things cross the screen slowly). That is
 * the reason for a perspective camera over an orthographic one.
 *
 * Layers, far to near:
 *   nebula plane (z -900, mirrored-repeat so it scrolls with no seam)
 *   3 star fields, planet disc, 2 asteroid belts (instanced), speed dust.
 */
const texLoader = new THREE.TextureLoader();
const preloaded = new Map<string, THREE.Texture>();

/** Load every sky/planet texture up front so sector switches never pop in. */
export async function preloadBackdrop() {
  const files: [string, string][] = [['nebula_a', 'jpg'], ['nebula_b', 'jpg'], ['nebula_c', 'jpg'], ['nebula_d', 'jpg'], ['planet_a', 'webp'], ['planet_b', 'webp'], ['planet_c', 'webp'], ['planet_d', 'webp']];
  await Promise.all(files.map(async ([n, ext]) => {
    const t = await texLoader.loadAsync(`textures/${n}.${ext}`);
    t.colorSpace = THREE.SRGBColorSpace;
    if (n.startsWith('nebula')) t.wrapS = THREE.MirroredRepeatWrapping;
    preloaded.set(n, t);
  }));
}

const nebulaFrag = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D tA, tB;
  uniform float uMix, uOffA, uOffB, uGain;
  void main() {
    vec2 ua = vec2(vUv.x * 1.0 + uOffA, vUv.y);
    vec2 ub = vec2(vUv.x * 1.0 + uOffB, vUv.y);
    vec3 a = texture2D(tA, ua).rgb;
    vec3 b = texture2D(tB, ub).rgb;
    vec3 c = mix(a, b, uMix);
    // Keep the sky dark and rich so the play layer owns the contrast.
    c = pow(c, vec3(1.15)) * uGain;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const starVert = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  uniform float uTime, uWarp;
  varying vec3 vColor;
  varying float vTw;
  void main() {
    vColor = aColor;
    vTw = 0.65 + 0.35 * sin(uTime * (1.5 + aPhase) + aPhase * 10.0);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (300.0 / -mv.z) * (1.0 + uWarp * 0.6);
    gl_Position = projectionMatrix * mv;
  }
`;
const starFrag = /* glsl */ `
  varying vec3 vColor;
  varying float vTw;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    float core = exp(-d * d * 10.0);
    float cross = (exp(-abs(p.x) * 40.0) + exp(-abs(p.y) * 40.0)) * exp(-d * 2.0) * 0.4;
    float a = (core + cross) * vTw;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor * a, 1.0);
  }
`;

interface Layer { obj: THREE.Object3D; z: number; span: number; positions?: Float32Array; points?: THREE.Points }

export class Backdrop {
  speed = 7;            // world units / second the ship "flies"
  warp = 0;             // 0..1 warp intensity during sector transitions
  private nebula: THREE.Mesh;
  private nebMat: THREE.ShaderMaterial;
  private starLayers: Layer[] = [];
  private planet: THREE.Mesh;
  private planetMat: THREE.MeshBasicMaterial;
  private planetX = 0;
  private belts: { mesh: THREE.InstancedMesh; data: { x: number; y: number; z: number; s: number; rx: number; ry: number; vr: number }[] }[] = [];
  private textures = new Map<string, THREE.Texture>();
  private time = 0;
  private dummy = new THREE.Object3D();
  private dust: { x: number; y: number; z: number; s: number }[] = [];
  /** 1 in open space, fades to 0 inside caves (in a tunnel the streaks read as rain). */
  dustOn = 1;
  private dustK = 1;
  private hidden = false;
  /** A solid wall fills the view (the guardian's lair): draw and move nothing behind it. */
  set covered(on: boolean) {
    if (on === this.hidden) return;
    this.hidden = on;
    for (const o of [this.nebula, this.planet, ...this.starLayers.map((l) => l.obj), ...this.belts.map((b) => b.mesh)]) o.visible = !on;
  }

  constructor(private stage: Stage, private sprites: Sprites) {
    const scene = stage.scene;
    for (const [n, t] of preloaded) this.textures.set(n, t);

    this.nebMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: nebulaFrag, depthWrite: false,
      uniforms: {
        tA: { value: this.textures.get('nebula_a') }, tB: { value: this.textures.get('nebula_b') },
        uMix: { value: 0 }, uOffA: { value: 0 }, uOffB: { value: 0 }, uGain: { value: 0.85 },
      },
    });
    this.nebula = new THREE.Mesh(new THREE.PlaneGeometry(2600, 1040), this.nebMat);
    this.nebula.position.z = -900;
    this.nebula.renderOrder = -10;
    scene.add(this.nebula);

    // Star fields: far, mid, near.
    for (const [z, count, size] of [[-700, 1400, 2.2], [-320, 700, 1.9], [-140, 260, 1.7]] as const) {
      this.addStars(z, count, size);
    }

    this.planetMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false });
    this.planet = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.planetMat);
    this.planet.position.z = -560;
    this.planet.renderOrder = -5;
    scene.add(this.planet);

    // Asteroid belts: one far drifting band and one closer, sparser band.
    for (const [zMin, zMax, count, sMin, sMax] of [[-320, -170, 14, 4, 9]] as const) {
      for (let v = 0; v < 4; v++) {
        const rock = instance('asteroids', `rock_${v}`);
        const mesh0 = rock.root as THREE.Mesh;
        const geo = mesh0.geometry;
        const mat = mesh0.material as THREE.Material;
        const n = Math.ceil(count / 4);
        const mesh = new THREE.InstancedMesh(geo, mat, n);
        mesh.frustumCulled = false;
        const data = [];
        for (let i = 0; i < n; i++) {
          const z = zMin + Math.random() * (zMax - zMin);
          const hs = this.stage.halfSizeAt(z);
          data.push({
            x: (Math.random() * 2 - 1) * hs.hw * 1.3, y: (Math.random() * 2 - 1) * hs.hh * 0.95, z,
            s: sMin + Math.random() * (sMax - sMin), rx: Math.random() * 6, ry: Math.random() * 6,
            vr: (Math.random() - 0.5) * 0.4,
          });
        }
        this.belts.push({ mesh, data });
        scene.add(mesh);
      }
    }
    for (let i = 0; i < 70; i++) {
      this.dust.push({ x: (Math.random() * 2 - 1) * 26, y: (Math.random() * 2 - 1) * 16, z: -12 + Math.random() * 14, s: Math.random() });
    }
  }

  private addStars(z: number, count: number, size: number) {
    const hs = this.stage.halfSizeAt(z);
    const span = hs.hw * 2 * 1.6;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    const ph = new Float32Array(count);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * span;
      pos[i * 3 + 1] = (Math.random() * 2 - 1) * hs.hh * 1.25;
      pos[i * 3 + 2] = z + (Math.random() - 0.5) * 40;
      const t = Math.random();
      c.setHSL(t < 0.7 ? 0.6 : t < 0.9 ? 0.08 : 0.85, 0.5, 0.75);
      const b = Math.pow(Math.random(), 3) * 2.5 + 0.35;
      col[i * 3] = c.r * b; col[i * 3 + 1] = c.g * b; col[i * 3 + 2] = c.b * b;
      sz[i] = size * (0.5 + Math.pow(Math.random(), 4) * 2.2);
      ph[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: starVert, fragmentShader: starFrag, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uWarp: { value: 0 } },
    });
    const points = new THREE.Points(g, m);
    points.frustumCulled = false;
    points.renderOrder = -8;
    this.stage.scene.add(points);
    this.starLayers.push({ obj: points, z, span, positions: pos, points });
  }

  /** Apply a sector's look. `blend` = true crossfades the sky over the warp. */
  setSector(s: SectorDef, slot: 'A' | 'B') {
    const tex = this.textures.get(s.nebula)!;
    if (slot === 'A') this.nebMat.uniforms.tA.value = tex; else this.nebMat.uniforms.tB.value = tex;
    this.planetMat.map = this.textures.get(s.planet)!;
    this.planetMat.color.setHex(s.planetTint);
    this.planetMat.needsUpdate = true;
    const sizes = this.stage.halfSizeAt(this.planet.position.z);
    const d = sizes.hh * 0.95;
    this.planet.scale.set(d, d, 1);
    this.planetX = sizes.hw * 0.75;
    this.planet.position.set(this.planetX, sizes.hh * 0.22, this.planet.position.z);
    this.stage.scene.fog = new THREE.FogExp2(s.fog, 0.0034);
    this.stage.keyLight.color.setHex(s.keyLight);
    this.stage.rimLight.color.setHex(s.rimLight);
  }

  setSkyMix(m: number) { this.nebMat.uniforms.uMix.value = m; }

  /** Environment map source: whichever sky is currently dominant. */
  skyTexture(name: string) { return this.textures.get(name)!; }

  /** camVx/camVy: how the course camera moved (world units/s); 3.4 right is the normal scroll. */
  update(dt: number, camVx = 3.4, camVy = 0) {
    this.time += dt;
    if (this.hidden) return;
    const k = camVx / 3.4;
    const v = this.speed * (k + this.warp * 14);
    const dx = v * dt;
    // climbing or diving a shaft: the whole sky slides vertically too (parallax does the rest)
    const dy = this.speed * (camVy / 3.4) * dt;
    // nebula: drift very slowly; both slots offset together so the crossfade is aligned
    const u = this.nebMat.uniforms;
    u.uOffA.value += dx * 0.000035;
    u.uOffB.value = u.uOffA.value;
    for (const L of this.starLayers) {
      const pos = L.positions!;
      const half = L.span / 2;
      const hh = this.stage.halfSizeAt(L.z).hh * 1.25;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] -= dx;
        if (pos[i] < -half) pos[i] += L.span;
        else if (pos[i] > half) pos[i] -= L.span;
        if (dy) {
          pos[i + 1] -= dy;
          if (pos[i + 1] < -hh) pos[i + 1] += hh * 2;
          else if (pos[i + 1] > hh) pos[i + 1] -= hh * 2;
        }
      }
      L.points!.geometry.getAttribute('position').needsUpdate = true;
      const m = L.points!.material as THREE.ShaderMaterial;
      m.uniforms.uTime.value = this.time;
      m.uniforms.uWarp.value = this.warp;
    }
    // planet: parallax drift; during warp it slides off and the next one arrives
    this.planet.position.x -= dx * 0.6;
    // vertical drift in shafts, easing back home afterwards
    this.planet.position.y -= dy * 0.5;
    const home = this.stage.halfSizeAt(this.planet.position.z).hh * 0.22;
    this.planet.position.y += (home - this.planet.position.y) * (1 - Math.exp(-dt * 0.15));
    const ps = this.stage.halfSizeAt(this.planet.position.z);
    if (this.planet.position.x < -ps.hw - this.planet.scale.x) this.planet.position.x = ps.hw + this.planet.scale.x;

    for (const belt of this.belts) {
      const { mesh, data } = belt;
      for (let i = 0; i < data.length; i++) {
        const r = data[i];
        r.x -= dx; r.y -= dy;
        const hs = this.stage.halfSizeAt(r.z);
        if (r.y < -hs.hh * 1.2) r.y += hs.hh * 2.4; else if (r.y > hs.hh * 1.2) r.y -= hs.hh * 2.4;
        const lim = hs.hw * 1.3 + r.s * 2;
        if (r.x < -lim) { r.x = lim; r.y = (Math.random() * 2 - 1) * hs.hh * 0.95; }
        r.rx += r.vr * dt; r.ry += r.vr * 0.7 * dt;
        this.dummy.position.set(r.x, r.y, r.z);
        this.dummy.rotation.set(r.rx, r.ry, 0);
        this.dummy.scale.setScalar(r.s);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(i, this.dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    // Speed dust: faint streaks on and around the play plane. They lengthen in warp.
    // streaks point along the camera's motion (sideways normally, vertical in a shaft)
    const rot = Math.atan2(dy, dx || 1e-6);
    this.dustK += (Math.max(this.dustOn, this.warp) - this.dustK) * (1 - Math.exp(-dt * 2.5));
    for (const d of this.dust) {
      d.x -= dx * (1.6 + d.s);
      d.y -= dy * (1.6 + d.s);
      if (d.x < -28) { d.x = 28; d.y = (Math.random() * 2 - 1) * 16; }
      if (d.x > 28) { d.x = -28; d.y = (Math.random() * 2 - 1) * 16; }
      if (d.y < -16) { d.y = 16; d.x = (Math.random() * 2 - 1) * 26; }
      if (d.y > 16) { d.y = -16; d.x = (Math.random() * 2 - 1) * 26; }
      const len = 0.25 + this.warp * 14 + d.s * 0.3;
      const a = (0.25 + this.warp * 0.6) * this.dustK;
      if (a < 0.005) continue;
      this.sprites.push(d.x, d.y, d.z, len, 0.05 + this.warp * 0.05, rot, 0.5 * a, 0.65 * a, 1.0 * a, 0.7, Shape.Bolt);
    }
  }
}

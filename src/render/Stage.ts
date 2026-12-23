import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Darkness } from './Darkness';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * The fixed logical play field. Gameplay never sees pixels or aspect ratios:
 * every rule works in these units on the z = 0 plane. The camera is fitted so
 * this whole rectangle is always visible; wider screens just show more scenery.
 */
export const PLAY = { halfW: 16, halfH: 9 };
/** How far the ship can push the camera up or down: 20% of the screen height. */
export const LOOK = PLAY.halfH * 2 * 0.2;
/** During a boss fight the arena opens up: the ship can drag the camera this far up or down. */
export const BOSS_LOOK = 8;
/** The current look range (eases between LOOK and BOSS_LOOK). */
export const VIEW = { look: LOOK };
/** Everything the ship can reach vertically: the screen plus the look range. Changes with VIEW. */
export const ARENA = { halfW: PLAY.halfW, halfH: PLAY.halfH + LOOK };
export function setLook(look: number) { VIEW.look = look; ARENA.halfH = PLAY.halfH + look; }

/**
 * Bloom (the glow) blurs a fixed number of PIXELS per step, so on a small,
 * low-resolution screen the same glow covers far more of the picture: on a
 * laptop it smeared into mud, while on a big 4K monitor it looked tight. So
 * the bloom always works at this many pixels tall, whatever the screen, and
 * looks the same everywhere.
 */
const BLOOM_HEIGHT = 1440;

/** Camera distance from the play plane, and its (narrow) vertical field of view. */
const CAM_Z = 46;
const FOV = 24;
const KEY_POS = new THREE.Vector3(-14, 18, 26);
const lampDir = new THREE.Vector3();

const gradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
    uAberration: { value: 0.0016 },
    uTime: { value: 0 },
    uWarp: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uFlash, uAberration, uTime, uWarp;
    uniform vec3 uFlashColor;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // Lens fringing grows toward the frame edge only; the play area stays crisp.
      vec2 off = c * (uAberration + uWarp * 0.012) * (0.4 + r2 * 3.0);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // Warp: a radial smear toward the centre-right vanishing point.
      if (uWarp > 0.001) {
        vec2 dir = vUv - vec2(0.62, 0.5);
        vec3 acc = col;
        for (int i = 1; i < 8; i++) {
          acc += texture2D(tDiffuse, vUv - dir * float(i) * 0.012 * uWarp).rgb;
        }
        col = mix(col, acc / 8.0, clamp(uWarp, 0.0, 1.0) * 0.8);
      }
      // Vignette: holds the eye on the ship lane.
      col *= mix(1.0, 0.55, smoothstep(0.12, 0.62, r2 * 1.6));
      col = mix(col, uFlashColor, clamp(uFlash, 0.0, 1.0));
      // A whisper of grain keeps big dark gradients from banding.
      col += (hash(vUv * 1000.0 + uTime) - 0.5) * 0.012;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  envMap: THREE.Texture | null = null;
  keyLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  fillLight: THREE.HemisphereLight;
  frontFill: THREE.DirectionalLight;
  darkness: Darkness;
  shake = 0;
  /** Vertical camera offset (the ship's look up/down), world units. */
  look = 0;
  private shakeT = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 1, 2400);
    this.camera.position.set(0, 0, CAM_Z);
    this.camera.lookAt(0, 0, 0);

    // Lights: a warm key from upper-left-front, a coloured rim from behind
    // (sector-tinted), and a faint sky/ground fill so dark hulls never go flat.
    // Key: warm, high, from the front-left (the "sun"). Rim: sector colour,
    // grazing from above-behind so silhouettes get a bright edge against the
    // dark sky. Front fill: low cool light from the camera side so dark alien
    // hulls never collapse into black cutouts.
    this.keyLight = new THREE.DirectionalLight(0xfff1e0, 4.2);
    this.keyLight.position.copy(KEY_POS);
    this.rimLight = new THREE.DirectionalLight(0x5fd6ff, 6.0);
    this.rimLight.position.set(6, 16, -10);
    this.frontFill = new THREE.DirectionalLight(0x8fa6ff, 1.3);
    this.frontFill.position.set(8, -6, 30);
    this.fillLight = new THREE.HemisphereLight(0x8090ff, 0x1a0c22, 1.0);
    this.scene.add(this.keyLight, this.rimLight, this.frontFill, this.fillLight);

    this.darkness = new Darkness(this.scene);

    // HDR chain with MSAA on the scene target: bloom needs values above 1.
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.35, 1.0);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(gradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Build a reflection environment from the sector's nebula so metal hulls pick up its colours. */
  setEnvironmentFrom(tex: THREE.Texture) {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const src = tex.clone();
    src.mapping = THREE.EquirectangularReflectionMapping;
    src.needsUpdate = true;
    const env = pmrem.fromEquirectangular(src).texture;
    pmrem.dispose();
    this.envMap?.dispose();
    this.envMap = env;
    this.scene.environment = env;
    this.scene.environmentIntensity = 1.6;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    // after the composer (which sizes every pass to the screen): bloom at a fixed height
    this.bloom.setSize(Math.round(BLOOM_HEIGHT * w / h), BLOOM_HEIGHT);
    const aspect = w / h;
    this.camera.aspect = aspect;
    // Fit the PLAY rectangle (contain): on narrow screens widen the vertical FOV.
    const needHalfH = Math.max(PLAY.halfH * 1.04, (PLAY.halfW * 1.02) / aspect);
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(needHalfH / CAM_Z));
    this.camera.updateProjectionMatrix();
  }

  /**
   * Blackout: hand the scene's own lights over to the lamp. The key light swings
   * round to shine FROM the lure (and takes its colour), the rest nearly go out.
   * Reusing the existing lights matters: adding one would recompile every shader.
   */
  private relight() {
    const D = this.darkness, d = D.dark;
    if (d <= 0.003) {
      if (!this.saved) return;
      this.keyLight.color.copy(this.saved.key); this.keyLight.position.copy(KEY_POS);
      this.keyLight.intensity = 4.2; this.rimLight.intensity = 6.0; this.frontFill.intensity = 1.3; this.fillLight.intensity = 1.0;
      this.scene.environmentIntensity = 1.6;
      this.saved = null;
      return;
    }
    this.saved ??= { key: this.keyLight.color.clone() };
    const p = D.power, mix = THREE.MathUtils.lerp;
    this.keyLight.color.copy(this.saved.key).lerp(D.color, d);
    this.keyLight.position.copy(KEY_POS).lerp(lampDir.set(D.pos.x + 5, D.pos.y - this.look, 9), d);
    this.keyLight.intensity = mix(4.2, 1.6 + p * 1.6, d);
    this.rimLight.intensity = mix(6.0, 1.2, d);
    this.frontFill.intensity = mix(1.3, 0.35, d);
    this.fillLight.intensity = mix(1.0, 0.35, d);
    this.scene.environmentIntensity = mix(1.6, 0.4, d);
  }
  private saved: { key: THREE.Color } | null = null;

  addShake(amount: number) { this.shake = Math.min(1.2, this.shake + amount); }

  /** Visible half-size of the frustum at depth z (world z, camera looks down -Z). */
  halfSizeAt(z: number) {
    const d = CAM_Z - z;
    const hh = d * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    return { hw: hh * this.camera.aspect, hh };
  }

  render(dt: number, time: number) {
    this.shakeT += dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const s = this.shake * this.shake * 0.5;
    this.camera.position.set(
      Math.sin(this.shakeT * 53) * s, this.look + Math.cos(this.shakeT * 47) * s, CAM_Z,
    );
    this.camera.rotation.z = Math.sin(this.shakeT * 31) * s * 0.01;
    (this.grade.uniforms.uTime as THREE.IUniform).value = time;
    this.relight();
    this.darkness.render(this.renderer, this.camera, this.halfSizeAt(0), time);
    this.composer.render(dt);
  }
}

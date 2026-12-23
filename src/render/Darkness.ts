import * as THREE from 'three';
import type { Sprites } from '../fx/Sprites';
import { lamp } from './Materials';

/**
 * LIGHTS OUT. The anglerfish fight is played in the dark: the world is only
 * visible where something lights it.
 *
 * Two cheap steps, both skipped completely while `dark` is 0:
 *   1. Every glow sprite on screen (shots, sparks, engines, explosions) is drawn
 *      again as a big soft blob into a tiny 256x144 picture: "how lit is it here".
 *      So anything that glows lights its surroundings, with no list to maintain.
 *   2. One screen-sized quad, drawn after the world but before the glow sprites,
 *      multiplies the world by that picture plus the big lamp (the lure), and
 *      adds the lamp's haze. The sprites themselves are only turned down a
 *      little, so a shot in the dark can always be seen and dodged.
 * The quad is part of the normal scene pass, so darkness costs no extra
 * full-screen pass, and things in the dark don't leak into the bloom.
 */
const LW = 256, LH = 144;

export class Darkness {
  /** 0 = normal play, 1 = pitch black except for lights. */
  dark = 0;
  /** The lamp: where, how bright (0..1+), how far it reaches, its colour. */
  readonly pos = new THREE.Vector3();
  power = 0;
  radius = 11;
  readonly color = new THREE.Color(0xecffd4);
  /** The ship: it throws a shadow away from the lamp. */
  readonly ship = new THREE.Vector2(-100, 0);

  private rt = new THREE.WebGLRenderTarget(LW, LH, { type: THREE.HalfFloatType, depthBuffer: false });
  private lights = new THREE.Scene();
  readonly glowMat: THREE.ShaderMaterial;
  readonly quadMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;
  private sprites?: Sprites;

  constructor(scene: THREE.Scene) {
    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 iPos; attribute vec3 iSize; attribute vec4 iColor; attribute float iShape;
        varying vec2 vUv; varying float vK;
        void main() {
          vUv = position.xy * 2.0;
          bool only = iShape > 4.5;                      // Shape.Light: exact size and strength
          float lum = dot(iColor.rgb, vec3(0.3, 0.5, 0.2)) * iColor.a;
          vK = only ? iColor.a : min(max(lum - 0.25, 0.0) * 0.2, 0.42);
          vec2 size = only ? iSize.xy : iSize.xy * 1.15 + 3.4;
          vec2 c2 = position.xy * size;
          float c = cos(iSize.z), s = sin(iSize.z);
          vec4 mv = modelViewMatrix * vec4(iPos.xy, 0.0, 1.0);
          mv.xy += vec2(c * c2.x - s * c2.y, s * c2.x + c * c2.y);
          gl_Position = vK > 0.001 ? projectionMatrix * mv : vec4(9.0, 9.0, 9.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying float vK;
        void main() {
          float a = max(1.0 - dot(vUv, vUv), 0.0);
          gl_FragColor = vec4(vec3(a * a * vK), 1.0);
        }`,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    });

    this.quadMat = new THREE.ShaderMaterial({
      uniforms: {
        tLights: { value: this.rt.texture }, uDark: { value: 0 }, uTime: { value: 0 },
        uHalf: { value: new THREE.Vector2() }, uCam: { value: new THREE.Vector2() },
        uL: { value: new THREE.Vector4() }, uShip: { value: this.ship }, uColor: { value: this.color },
      },
      vertexShader: `varying vec2 vP; void main() { vP = position.xy * 2.0; gl_Position = vec4(vP, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform sampler2D tLights; uniform float uDark, uTime; uniform vec2 uHalf, uCam, uShip; uniform vec4 uL; uniform vec3 uColor;
        float h1(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 17351.37); }
        float n2(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
        }
        void main() {
          float lit = texture2D(tLights, vP * 0.5 + 0.5).r;
          vec3 haze = vec3(0.0);
          if (uL.z > 0.002) {
            vec2 d = uCam + vP * uHalf - uL.xy;
            float r = length(d) + 1e-3, q = r / uL.w;
            float fall = 1.0 / (1.0 + q * q * q);
            // the ship's shadow: a wedge that opens away from the lamp
            vec2 s = uShip - uL.xy; float sl = length(s) + 1e-3; s /= sl;
            float along = dot(d, s), across = abs(d.x * s.y - d.y * s.x);
            float wide = 0.62 * along / sl;
            float shade = smoothstep(sl - 0.2, sl + 1.4, along) * (1.0 - smoothstep(wide * 0.45, wide * 1.25, across)) * smoothstep(1.5, 4.0, sl);
            // shafts in the murk (noise round the unit circle, so there is no seam)
            vec2 dir = d / r;
            float ray = n2(dir * 5.0 + uTime * 0.12) * 0.6 + n2(dir * 13.0 - uTime * 0.2) * 0.4;
            lit += fall * uL.z * (1.0 - 0.8 * shade);
            haze = uColor * uL.z * (0.055 / (1.0 + q * q * 2.5) * (0.45 + 1.1 * ray)) * (1.0 - 0.7 * shade);
          }
          gl_FragColor = vec4(haze * uDark, mix(1.0, min(lit, 1.25), uDark));
        }`,
      transparent: true, depthWrite: false, depthTest: false,
      // result = haze + world * light
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.quadMat);
    this.quad.frustumCulled = false;
    this.quad.renderOrder = 19;      // after the world, just under the glow sprites (20)
    this.quad.visible = false;
    scene.add(this.quad);
  }

  /** Share the glow sprites' buffers: same instances, drawn a second time as light. */
  useSprites(sprites: Sprites) {
    this.sprites = sprites;
    const m = new THREE.Mesh(sprites.mesh.geometry, this.glowMat);
    m.frustumCulled = false;
    this.lights.add(m);
  }

  reset() { this.dark = 0; this.power = 0; }

  /** Called by Stage just before the scene is drawn. */
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, half: { hw: number; hh: number }, time: number) {
    const on = this.dark > 0.003;
    this.quad.visible = on;
    if (this.sprites) this.sprites.dim.value = 1 - 0.4 * this.dark * (1 - Math.min(1, this.power));
    const L = lamp.uLamp.value;
    if (!on) { L.w = 0; return; }
    camera.updateMatrixWorld();
    const v = this.pos.clone().applyMatrix4(camera.matrixWorldInverse);
    L.set(v.x, v.y, v.z, this.power * this.dark * 5);
    lamp.uLampColor.value.copy(this.color);
    const u = this.quadMat.uniforms;
    u.uDark.value = this.dark; u.uTime.value = time;
    u.uHalf.value.set(half.hw, half.hh); u.uCam.value.set(camera.position.x, camera.position.y);
    u.uL.value.set(this.pos.x, this.pos.y, this.power, this.radius);
    renderer.setRenderTarget(this.rt);
    renderer.render(this.lights, camera);
    renderer.setRenderTarget(null);
  }
}

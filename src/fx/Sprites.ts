import * as THREE from 'three';

/**
 * Immediate-mode glow sprites: every projectile, spark, flare and shockwave in
 * the game is one instance of a single additive quad, drawn in ONE draw call.
 *
 * Each frame, systems call push(...) for everything they want drawn, and
 * flush() uploads the lot. Nothing is retained between frames, so there is no
 * handle bookkeeping and nothing to leak.
 */
export enum Shape { Bolt = 0, Orb = 1, Ring = 2, Flare = 3, Spark = 4, /** Draws nothing: only lights the dark (Darkness.ts). */ Light = 5 }

const MAX = 6000;

const vert = /* glsl */ `
  attribute vec3 iPos;
  attribute vec3 iSize;     // x = length, y = width, z = rotation (radians)
  attribute vec4 iColor;    // rgb (HDR, may exceed 1) + alpha
  attribute float iShape;
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vShape;
  varying vec2 vAspect;
  void main() {
    vUv = position.xy * 2.0;   // plane is 1x1 -> uv in [-1, 1]
    vColor = iColor;
    vShape = iShape;
    vAspect = iSize.xy;
    float c = cos(iSize.z), s = sin(iSize.z);
    vec2 corner = vec2(position.x * iSize.x, position.y * iSize.y);
    corner = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y);
    vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
    mv.xy += corner;           // camera-facing: the camera never rotates
    gl_Position = iShape > 4.5 ? vec4(9.0, 9.0, 9.0, 1.0) : projectionMatrix * mv;
  }
`;

const frag = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vColor;
  varying float vShape;
  varying vec2 vAspect;
  uniform float uDim;
  void main() {
    vec2 p = vUv;
    float a = 0.0;
    vec3 hot = vec3(0.0);
    if (vShape < 0.5) {
      // Bolt: a capsule with a white-hot core. The capsule's straight section
      // is sized from the quad's aspect so the round caps never stretch.
      float k = clamp(1.0 - vAspect.y / max(vAspect.x, 1e-3), 0.0, 0.95);
      float d = length(vec2(max(abs(p.x) - k, 0.0) / (1.0 - k), p.y));
      a = exp(-d * d * 3.5);
      hot = vec3(1.0) * exp(-d * d * 22.0) * 0.7;
    } else if (vShape < 1.5) {
      float d = length(p);
      a = exp(-d * d * 4.5);
      hot = vec3(1.0) * exp(-d * d * 30.0);
    } else if (vShape < 2.5) {
      float d = length(p);
      a = exp(-pow((d - 0.82) / 0.07, 2.0)) + exp(-pow((d - 0.82) / 0.22, 2.0)) * 0.35;
      a *= smoothstep(1.0, 0.94, d);
    } else if (vShape < 3.5) {
      // Flare: an anamorphic streak plus a short vertical spike and a soft bloom.
      float h = exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 1.6);
      float v = exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 3.5) * 0.5;
      float g = exp(-dot(p, p) * 6.0);
      a = h + v + g;
      hot = vec3(1.0) * exp(-dot(p, p) * 60.0);
    } else {
      // Spark: needle with a hot head at +x, a fading tail toward -x.
      float tail = smoothstep(-1.0, 0.85, p.x) * smoothstep(1.0, 0.75, p.x);
      a = tail * exp(-p.y * p.y * 9.0);
      hot = vec3(1.0) * a * smoothstep(0.2, 0.9, p.x) * 0.8;
    }
    vec3 col = vColor.rgb * a + hot * vColor.a;
    float alpha = a * vColor.a;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(col * vColor.a * uDim, 1.0);
  }
`;

export class Sprites {
  mesh: THREE.Mesh;
  private pos: Float32Array;
  private size: Float32Array;
  private color: Float32Array;
  private shape: Float32Array;
  private geo: THREE.InstancedBufferGeometry;
  private n = 0;

  /** Overall brightness (Darkness.ts turns the glow down in a blackout). */
  readonly dim = { value: 1 };

  constructor(scene: THREE.Scene, renderOrder = 20) {
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.pos = new Float32Array(MAX * 3);
    this.size = new Float32Array(MAX * 3);
    this.color = new Float32Array(MAX * 4);
    this.shape = new Float32Array(MAX);
    const mk = (arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.geo.setAttribute('iPos', mk(this.pos, 3));
    this.geo.setAttribute('iSize', mk(this.size, 3));
    this.geo.setAttribute('iColor', mk(this.color, 4));
    this.geo.setAttribute('iShape', mk(this.shape, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uDim: this.dim }, vertexShader: vert, fragmentShader: frag,
      transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    scene.add(this.mesh);
  }

  /**
   * Queue one sprite. Colour is linear HDR: values above 1 feed the bloom.
   * len/wid are world units; rot is radians around the view axis.
   */
  push(x: number, y: number, z: number, len: number, wid: number, rot: number,
    r: number, g: number, b: number, alpha: number, shape: Shape) {
    if (this.n >= MAX) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.size[i * 3] = len; this.size[i * 3 + 1] = wid; this.size[i * 3 + 2] = rot;
    this.color[i * 4] = r; this.color[i * 4 + 1] = g; this.color[i * 4 + 2] = b; this.color[i * 4 + 3] = alpha;
    this.shape[i] = shape;
  }

  /** An invisible light of radius r: shows the world around (x, y) during a blackout. */
  light(x: number, y: number, r: number, strength: number) {
    this.push(x, y, 0, r * 2, r * 2, 0, 0, 0, 0, strength, Shape.Light);
  }

  pushC(x: number, y: number, z: number, len: number, wid: number, rot: number,
    c: THREE.Color, intensity: number, alpha: number, shape: Shape) {
    this.push(x, y, z, len, wid, rot, c.r * intensity, c.g * intensity, c.b * intensity, alpha, shape);
  }

  flush() {
    this.geo.instanceCount = this.n;
    for (const name of ['iPos', 'iSize', 'iColor', 'iShape']) {
      const a = this.geo.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
    this.n = 0;
  }
}

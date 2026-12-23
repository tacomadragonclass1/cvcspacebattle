import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneRigged } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MATERIALS, baseName } from './Materials';

/**
 * Loads the Blender GLBs once and hands out re-skinned instances.
 *
 * Every instance gets its OWN materials (from the factories in Materials.ts),
 * so one enemy can flash white on a hit without lighting up all of them.
 * Shader programs are still shared — three.js keys them by material type.
 */
export const MODEL_FILES = ['player', 'enemy_drone', 'enemy_swarm', 'enemy_limpet', 'enemy_lancer', 'enemy_spore', 'boss', 'boss_choir', 'boss_brood', 'boss_angler', 'boss_dragon', 'ember_cinder', 'ember_magmite', 'ember_dart', 'ember_bomb', 'ember_vent', 'ember_cone', 'ember_worm', 'living_gazer', 'living_slug', 'living_bell', 'living_eel', 'living_polyps', 'asteroids', 'token', 'capsule'] as const;
export type ModelName = (typeof MODEL_FILES)[number];

const cache = new Map<ModelName, THREE.Object3D>();

export async function loadModels(onProgress?: (f: number) => void) {
  const loader = new GLTFLoader();
  let done = 0;
  await Promise.all(MODEL_FILES.map(async (name) => {
    const gltf = await loader.loadAsync(`models/${name}.glb`);
    cache.set(name, gltf.scene);
    onProgress?.(++done / MODEL_FILES.length);
  }));
}

export interface ModelInstance {
  root: THREE.Object3D;
  /** Materials by base name, for runtime tweaks (core pulse, damage glow). */
  mats: Map<string, THREE.Material[]>;
  /** Lit (non-emissive) materials, for the hit flash. */
  lit: THREE.MeshStandardMaterial[];
  socket(name: string): THREE.Object3D | undefined;
  node(name: string): THREE.Object3D | undefined;
  flash(amount: number): void;
  /** Living-sector creatures: the shader inputs of every material (gaze, flare...). */
  living: { uSeed: { value: number }; uFlare: { value: number }; uGaze?: { value: THREE.Vector3 }; uFire?: { value: number } }[];
}

export function instance(name: ModelName, sub?: string): ModelInstance {
  const src = cache.get(name);
  if (!src) throw new Error(`model ${name} not loaded`);
  let root = cloneRigged(src);     // (a plain clone would leave a skinned copy tied to the original's bones)
  if (sub) {
    const part = root.getObjectByName(sub);
    if (!part) throw new Error(`${name} has no node ${sub}`);
    part.removeFromParent();   // detach from the cloned scene, or nobody adds it to the real one
    part.position.set(0, 0, 0);
    root = part;
  }
  const mats = new Map<string, THREE.Material[]>();
  const lit: THREE.MeshStandardMaterial[] = [];
  const own = new Map<string, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material) => {
      const key = baseName(m.name);
      let mine = own.get(key);
      if (!mine) {
        const make = MATERIALS[key];
        mine = make ? make() : m.clone();
        mine.name = key;
        own.set(key, mine);
        if (!mats.has(key)) mats.set(key, []);
        mats.get(key)!.push(mine);
        if ((mine as THREE.MeshStandardMaterial).isMeshStandardMaterial) lit.push(mine as THREE.MeshStandardMaterial);
      }
      return mine;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
  // one creature, one clock: skin and eyes must move together or the eyes leave their sockets
  const seed = Math.random();
  const living: ModelInstance['living'] = [];
  for (const m of own.values()) if (m.userData.living) { m.userData.living.uSeed.value = seed; living.push(m.userData.living); }
  return {
    root, mats, lit, living,
    socket: (n) => root.getObjectByName(`socket_${n}`),
    node: (n) => root.getObjectByName(n),
    flash(a: number) {
      for (const m of lit) {
        m.emissive.setRGB(a, a * 0.92, a * 0.85);
        m.emissiveIntensity = 0.7;
      }
    },
  };
}

/** World position of a socket, projected onto the play plane's coordinates. */
export function socketWorld(inst: ModelInstance, name: string, out: THREE.Vector3) {
  const s = inst.socket(name);
  if (!s) return out.setFromMatrixPosition(inst.root.matrixWorld);
  s.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(s.matrixWorld);
}

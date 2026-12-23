import * as THREE from 'three';
import type { Stage } from './Stage';
import { instance, MODEL_FILES } from './Models';
import { BubbleVisual, CONSONANT_TINT } from './Bubble';
import { caveFlesh, caveRock, moltenRock } from './Materials';
import { textTexture } from './TextTex';

/**
 * Compile every shader the game will ever need while the title screen is up,
 * and keep it compiled.
 *
 * three.js compiles a shader the first time something using it is drawn. On a
 * fast GPU that is invisible; on a cheap school laptop (Intel graphics, Windows,
 * where WebGL goes through Direct3D) each compile can freeze the game for a
 * noticeable moment, and most of them used to land in the first ten seconds of
 * play (letter bubbles, the first enemies, meteors, cave rock, the boss).
 *
 * three.js also FREES a shader when the last material using it is disposed, so
 * every popped bubble set or sector change could trigger the same compile
 * again. The warm set below is never disposed, which pins every shader for the
 * life of the page. Nothing here changes how anything looks.
 */
const keep: THREE.Object3D[] = [];

export async function warmUp(stage: Stage, rt: THREE.WebGLRenderTarget, caveStyle: { rock: number; glow: number }, fog: number) {
  const r = stage.renderer;
  const group = new THREE.Group();

  // every model, with the same per-instance materials the game gives it
  for (const name of MODEL_FILES) group.add(instance(name).root);

  // play-plane meteors swap in the molten look at spawn (Enemies.ts)
  const rock = instance('asteroids', 'rock_0').root;
  rock.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = moltenRock(); });
  group.add(rock);

  // a letter bubble (thin-film shader, glow, letter plate)
  group.add(new BubbleVisual('a', 1, CONSONANT_TINT).group);

  // cave rock: walls, back walls, foreground rocks (same attributes as the real chunks)
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  geo.setAttribute('aLip', new THREE.Float32BufferAttribute([0, 0, 0], 1));
  geo.setAttribute('aIn', new THREE.Float32BufferAttribute([0, 0, 0], 1));
  for (const [back, fg] of [[false, false], [true, false], [false, true]] as const) {
    group.add(new THREE.Mesh(geo, caveRock(caveStyle.rock, caveStyle.glow, back, fog, fg)));
    group.add(new THREE.Mesh(geo, caveRock(caveStyle.rock, caveStyle.glow, back, fog, fg, true)));
    group.add(new THREE.Mesh(geo, caveFlesh(caveStyle.rock, caveStyle.glow, back, fog, fg)));
  }

  // the blackout (Darkness.ts): its light blobs and the dark itself
  group.add(new THREE.Mesh(geo, stage.darkness.glowMat), new THREE.Mesh(geo, stage.darkness.quadMat));

  // Compile against the real scene (same lights, fog, environment) and into the
  // HDR target the game actually draws into: a shader built for the screen
  // instead would have tone mapping baked in and not be reused.
  stage.scene.add(group);
  const prev = r.getRenderTarget();
  r.setRenderTarget(rt);
  try {
    await r.compileAsync(group, stage.camera, stage.scene);
  } finally {
    r.setRenderTarget(prev);
    stage.scene.remove(group);
  }
  keep.push(group);

  // Upload textures now rather than on first draw: every model texture and the letter plates.
  group.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (!m) return;
    for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) r.initTexture(v as THREE.Texture);
  });
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') r.initTexture(textTexture(ch));
}

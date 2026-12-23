# Architecture

## The one big idea
Gameplay is 2D: everything lives on the z = 0 plane in a logical field 32 x 18
units (`PLAY` in `src/render/Stage.ts`), with plain circle collisions. The 3D is
presentation: a narrow-lens perspective camera, so the scrolling scenery (stars,
planet, asteroid belts, nebula) gets real parallax for free. Wider screens just
show more scenery; rules never change.

The ship can push the camera up or down by 20% of the screen (`LOOK`), so the
reachable field is `ARENA` (32 x 25.2). That is a render offset only.

## Play vs world coordinates (`game/Course.ts`)
Everything in play uses play coordinates centred on the screen. The Course owns
the camera's position in the WORLD and the cavern rock. Normally the camera
slides right at `SCROLL`; when the course moves it any other way (up a shaft,
holding at a fork, boosting out of a cave) `Game.shiftWorld` moves every object
by the difference, so they keep their place in the world. Rock is a signed
distance field built from the pieces in `data/caverns.ts`; the same function
drives collisions, letter/enemy placement and the chunked meshes (marching
squares, 8x8-unit chunks, built a few per frame ahead of the camera).

## Frame order (fixed 60 Hz step, `src/game/Game.ts`)
director → course (camera, world shift) → backdrop → player → rock collision →
camera look → trail → field → enemies → boss → word weapons → shots → tokens →
wingmen → particles → rings → HUD. Render once per animation frame.

## Modules
- `render/` — Stage (renderer, HDR bloom, colour grade), Backdrop (scrolling world),
  Models (GLB loading + per-instance materials), Materials (THE visual language),
  Bubble (soap-film letter bubble), TextTex (Andika letter textures).
- `fx/` — Sprites (every glow/projectile/spark in one instanced draw call), Particles.
- `game/` — Director (phase machine for one cycle), Course (camera path + caves),
  WordPlanner (which letters to offer), Player, Trail (the 3 trailing letters),
  Field (letter pickups), Shots, Enemies, WordWeapons, Boss, Tokens (sight words + rewards).
- `data/` — all content. Change words, rewards, weapons, sectors here.
- `ui/` — HTML HUD.

## The cycle (`game/Director.ts`)
intro → initial consonant → vowel → final consonant → blend (sounds played c…a…t,
then quickly) → judge (real word = weapon, otherwise soft fizzle) → run (the rest
of the cave, armed) → warning → boss → victory → letters released (pop in reading
order) → warp to next sector → repeat.

The letter phases fly through the sector's caves. A cave is: mouth, then at least
`cave.length` pieces from the sector's pool (the fork always comes early), then
the exit. It only ends once the word is built AND that length is flown, so a fast
reader still gets the whole level. The boss waits until the rock is gone.

## Level pieces (`data/caverns.ts`)
Each piece starts and ends with the same tunnel, so any can follow any. Pieces:
winding, pillars, climb (camera goes up a shaft), descent, pinch, chamber, and
fork — a dead end you must back out of: the camera waits ("pace") and follows the
ship both ways until it passes a point only the right branch reaches; hesitate
and chevrons light the way. Shafts are "quiet" (no waves or letter drops).
Turrets (`limpets`) and bonus crystals (`gems`) are placed per piece. `bunkers`
hides turrets in floor pits and ceiling pockets (`hidden`) that straight shots
can't reach — that's what missiles are for.

## Missiles (`game/Missiles.ts`)
From the capsule pickup (Course places one at random mid-cave; always one early
while the player can use it). Tier 1 drops to the floor, tier 2 adds the ceiling.
A missile crawls: it moves along the rock's surface tangent and is held a fixed
distance off it, so it runs down into pits and up the far wall. In open space the
floor/ceiling is the edge of the play area. Lost with the ship.

## Bosses (`game/Boss.ts` + `game/bossDefs.ts`)
Boss.ts is the engine (health, attack timing, shedding sight words, death);
bossDefs.ts describes each creature: model, hit zones (fixed or following a
socket on a moving part), attack cycle per health phase, and a pose function.
Each guards a core behind something that opens (`open`: jaws / ribcage / shell).
Sector 1 The Maw, 2 The Last Light (anglerfish, below), 3 The Ember Wyrm
(fire-breathing dragon, below), 4 The Brood Mother (lunging heads, tail
sweep, births spore mines).

The Last Light sets `lightsOut`: the arena goes black (`render/Darkness.ts`), the
lure lights it in bursts, and the boss only takes damage while lit. Its walls
(`Course.enterLair`) are scenery with no collision, and the sky behind them is not
drawn. Keep bursts seconds apart: never strobe the screen (photosensitivity).

## Letter offering rules (`game/WordPlanner.ts`)
Initial comes from a real word. Every offered vowel can still make a real word.
Finals: at least two make real words; sometimes one decoy (non-word) is included.

## Art pipeline
Blender scripts in `tools/blender/` build every model from code and export GLB.
Materials are assigned by NAME only; `render/Materials.ts` replaces them at load
time, so all models share one look. Sockets (`socket_gun`, `socket_engine_L`,
`socket_core` ...) are empties the game reads for muzzle and effect positions.
Boss parts the game animates are separate named nodes with pivots at their hinges.
Krea 2 (`tools/krea.py`) produced the concepts in `art/concepts` and the nebula
and planet textures.

## Testing
`window.__game` is a permanent inspection handle. Dev URL flags: `?cave=fork`
(that piece first), `?sector=2` (start in sector 2). `tools/test/shot.mjs` drives a
headless Chrome over DevTools and screenshots (frame rate is NOT measurable there).

## Ember Reach: the volcano (sector 3)

`cave.molten` in `sectors.ts` switches the whole theme on:

- **Rock** - `caveRock(..., molten)`: lava in the wall cracks, slow lava falls on the
  back wall. Both are kept dimmer than anything that can hurt.
- **Volcanoes** - `Course.placeCones` grows them, `game/Volcano.ts` runs them: a 1.4 s
  rumble and glow, then an eruption. Thin sparks are scenery; round white-hearted
  `lava` shots hurt. During a letter choice, in shafts and in dead ends: sparks only.
- **Sandworms** - `game/Worms.ts`: a body laid along a curve in WORLD units (no
  shifting needed). 1.5 s of dust at the break-out point first. One at a time, never
  launched during a letter choice.
- **Enemies** - cinder, magmite, dart, bomb and vent play the roles of swarm, drone,
  lancer, spore and limpet (`ROLE` in `Enemies.ts`).
- **The Ember Wyrm** - `BOSSES.dragon`, `fire: true`. The `breath` attack in `Boss.ts`
  lights in the chest and climbs the neck (`fireUp`); the heart is bare meanwhile.
  `Course.enterLair` fades the hall in when the warning starts. Its death throbs
  slowly on purpose: never strobe the screen.

Models: `tools/blender/dragon.py`, `ember.py`, `rig.py` (bones). The Hollow Choir is
no longer used by a sector but is still in `BOSSES`.

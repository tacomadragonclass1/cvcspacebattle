# Architecture

## The one big idea
The camera never moves. Gameplay is 2D: everything lives on the z = 0 plane in a
fixed logical field 32 x 18 units (`PLAY` in `src/render/Stage.ts`), with plain
circle collisions. The 3D is presentation: a narrow-lens perspective camera, so
the scrolling scenery (stars, planet, asteroid belts, nebula) gets real parallax
for free. Wider screens just show more scenery; rules never change.

## Frame order (fixed 60 Hz step, `src/game/Game.ts`)
director → backdrop → player → trail → field → enemies → boss → word weapons →
shots → tokens → wingman → particles → rings → HUD. Render once per animation frame.

## Modules
- `render/` — Stage (renderer, HDR bloom, colour grade), Backdrop (scrolling world),
  Models (GLB loading + per-instance materials), Materials (THE visual language),
  Bubble (soap-film letter bubble), TextTex (Andika letter textures).
- `fx/` — Sprites (every glow/projectile/spark in one instanced draw call), Particles.
- `game/` — Director (phase machine for one cycle), WordPlanner (which letters to
  offer), Player, Trail (the 3 trailing letters), Field (letter pickups), Shots,
  Enemies, WordWeapons, Boss, Tokens (sight words + rewards).
- `data/` — all content. Change words, rewards, weapons, sectors here.
- `ui/` — HTML HUD.

## The cycle (`game/Director.ts`)
intro → initial consonant → vowel → final consonant → blend (sounds played c…a…t,
then quickly) → judge (real word = weapon, otherwise soft fizzle) → warning → boss
→ victory → letters released (pop in reading order) → warp to next sector → repeat.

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
`window.__game` is a permanent inspection handle. `tools/test/shot.mjs` drives a
headless Chrome over DevTools and screenshots (frame rate is NOT measurable there).

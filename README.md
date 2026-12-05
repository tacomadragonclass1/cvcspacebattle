# CVC Space Battle

A 2.5D side-scrolling space shooter where the power-ups are words.
Fly through letter bubbles to spell a three-letter (CVC) word; a real word turns
the letters into a weapon. The boss sheds sight words that give rewards.

## Run it

    npm install
    npm run build
    npm run preview          # http://127.0.0.1:4190

Controls: arrows / WASD fly · hold Space (or Z, or gamepad A) to fire · Esc pause · M mute.
URL flags: `?mute` (silent), `?autostart` (skip the title screen).

## Change the content (no code needed)

| What | File |
|---|---|
| Accepted CVC words | `src/data/words.ts` |
| Sight words + the reward each gives | `src/data/sightwords.ts` |
| Reward tuning (durations, amounts) | `src/data/rewards.ts` |
| Word weapons (+ optional word→weapon map) | `src/data/weapons.ts` |
| Sectors: backdrop, colours, enemy waves, boss health | `src/data/sectors.ts` |

## Rebuild the art

    blender -b -P tools/blender/ship.py      # -> public/models/player.glb   (add `-- --preview` for check renders)
    blender -b -P tools/blender/enemies.py   # -> enemy_drone.glb, enemy_swarm.glb
    blender -b -P tools/blender/boss.py      # -> boss.glb
    blender -b -P tools/blender/props.py     # -> asteroids.glb, token.glb
    tools/krea.py OUT.png W H SEED "prompt"  # one Krea 2 render via local ComfyUI (kept off Google Drive)

See `docs/ARCHITECTURE.md` for how it fits together.

Letter sounds: human recordings from Pronunciation Studio (pronunciationstudio.com),
used under their non-profit educational permission.

# CVC Space Battle

A 2.5D side-scrolling space shooter where the power-ups are words.
Fly through letter bubbles to spell a three-letter (CVC) word; a real word turns
the letters into a weapon. The boss sheds sight words that give rewards.

## Play it

Live: https://tacomadragonclass1.github.io/cvcspacebattle/ — every push to `main` rebuilds it
(`.github/workflows/deploy.yml`).

## Run it

    npm install
    npm run build
    npm run preview          # http://127.0.0.1:4190

Controls: arrows / WASD fly · hold Space (or Z, or gamepad A) to fire · Esc pause · M mute.
Xbox controller: stick / d-pad fly · A fire · A or Menu launches from the title · Menu or View pauses ·
pause and game-over menus: up/down to choose, A to pick (Menu also picks at game over), B resumes.
8BitDo controller: minus, plus, and the square and star buttons below them all pause and resume
(and pick CONTINUE at game over). Works in X-input, Switch and D-input modes; `?pad` shows what a pad sends.
The letters follow the leader like a snake: each one rides the exact path the ship flew and parks when you stop.
Back up and the ship retraces its path, so the letters it passes end up in front of it.
URL flags: `?mute` (silent), `?autostart` (skip the title screen), `?pad` (controller button readout).
Testing flags: `?cave=fork` (play that cave piece first), `?sector=2` (start in sector 2).

## Change the content (no code needed)

| What | File |
|---|---|
| Accepted CVC words | `src/data/words.ts` |
| Sight words + the reward each gives | `src/data/sightwords.ts` |
| Reward tuning (durations, amounts) | `src/data/rewards.ts` |
| Word weapons (+ optional word→weapon map) | `src/data/weapons.ts` |
| Sectors: backdrop, colours, enemy waves, cave look + length, which boss + its health | `src/data/sectors.ts` |
| Easier start (fewer enemies in the first sectors) | `EASY_START` in `src/data/sectors.ts` |
| Bosses: hit zones, attack order per phase, animation | `src/game/bossDefs.ts` |
| Cave pieces (the level design: tunnels, shafts, forks, turrets) | `src/data/caverns.ts` |

## Rebuild the art

    blender -b -P tools/blender/ship.py      # -> public/models/player.glb   (add `-- --preview` for check renders)
    blender -b -P tools/blender/enemies.py   # -> enemy_drone.glb, enemy_swarm.glb
    blender -b -P tools/blender/enemies2.py  # -> enemy_limpet.glb, enemy_lancer.glb, enemy_spore.glb
    blender -b -P tools/blender/boss.py      # -> boss.glb (The Maw)
    blender -b -P tools/blender/bosses2.py   # -> boss_choir.glb, boss_brood.glb
    blender -b -P tools/blender/pickups.py   # -> capsule.glb (missile power-up)
    blender -b -P tools/blender/props.py     # -> asteroids.glb, token.glb
    tools/krea.py OUT.png W H SEED "prompt"  # one Krea 2 render via local ComfyUI (kept off Google Drive)

## Word voice

Whole words are spoken in the "Amy A" voice (Fish Audio Drama 3, cloned in the
Drama 3 Studio console). After adding words to `src/data/words.ts` or
`src/data/sightwords.ts`, record the new ones with:

    python3 tools/make_voice.py          # only words without a recording
    python3 tools/make_voice.py cat sun  # re-record specific words

Each take is checked by speech recognition and retried with new seeds if it
doesn't hear the right word; `art/voice/report.json` lists anything to check by ear.
Stop the Drama 3 Studio console first if it's running (both want the GPU).

See `docs/ARCHITECTURE.md` for how it fits together.

Letter sounds: human recordings from Pronunciation Studio (pronunciationstudio.com),
used under their non-profit educational permission.

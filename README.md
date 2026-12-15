# Skipper Inc.

A boat-captain career game for the browser, targeting **CrazyGames** publication.
Start with a small fishing boat out of the port of **Georgetown**, earn money and reputation
on missions, and work your way up to a luxury yacht.

- Design and engine decision: [`docs/ENGINE_AND_FEATURES.md`](docs/ENGINE_AND_FEATURES.md)
- Visual style: [`docs/STYLE_GUIDE.md`](docs/STYLE_GUIDE.md); cover art in `art/cover/`
- Status: **boat-feel prototype** (ocean + one boat + physics + tuning panel). No missions yet.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # physics / wave unit tests (headless)
npm run build    # static build in dist/ (relative paths, ready for a CrazyGames upload)
```

## Controls

| Key | Action |
|---|---|
| `W` / `S` | Throttle lever up / down (it stays where you leave it; `S` below zero = reverse) |
| `A` / `D` | Steer (wheel self-centres) |
| `Space` / `X` | Throttle to idle |
| `0`–`9` | Throttle presets |
| `R` | Reset boat |
| Mouse drag | Look around (camera returns to chase view) |
| `M` / `H` | Mute / hide tuning panel |

The **Boat feel tuning** panel (top right) edits every physics number live: sea state presets
(glassy → storm), engine, hull, drag, planing, camera. "Copy params as JSON" exports a set you like.

## How the prototype works

- `src/ocean/waves.ts` — five Gerstner waves. The **same** wave set drives the GPU water surface
  (`ocean.ts`) and the CPU height queries, so the boat floats on exactly what you see.
- `src/boat/physics.ts` — 6-DOF rigid body with 8 buoyancy points sampling the waves; pitch, roll and
  heave emerge from that. Displacement "hump", planing transition, outboard thrust and steering,
  keel grip, banking, windage, slam detection and a passenger **comfort** meter.
- `src/ocean/ocean.ts` — toon-leaning water shader (banded light, hard sun glint, crest foam from the
  wave fold, horizon haze), colours from the cover art. `src/sky.ts` — flat cartoon sun and clouds.
- `src/fx/wake.ts` — surface foam wake, bow wave and slam spray. `src/audio.ts` — synthesised engine.
- `tests/physics.test.ts` — guards the feel: floats level, planes at ~23 kn, turns and banks inwards
  towards the wheel, survives rough sea.

## Known limits (prototype)

- Placeholder boat model (procedural); real boats come from the supplied art.
- Keyboard only (touch / gamepad planned), no collisions, no land, no missions, no save.
- Tuned by numbers and a software-rendered browser: **performance on real GPUs / phones is not yet measured.**

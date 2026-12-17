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
| `W` | Hold to open the throttle; release and it eases back to idle, so the boat slows gradually |
| `S` | Throttle down / reverse |
| `A` / `D` | Steer (wheel self-centres) |
| `Space` / `X` | Throttle to idle |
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
- `src/ocean/ocean.ts` — physically-inspired water shader: reflects the live sky cube map with Fresnel,
  turquoise subsurface scattering on crests, GGX sun glitter, wind ripples, lit foam from the wave fold,
  aerial perspective. `src/sky.ts` + `src/atmosphere.ts` — procedural atmosphere, small bright sun with halo,
  shaded fbm clouds; the sky is rendered to a cube map each few frames for reflections and boat lighting.
  `src/main.ts` — HDR pipeline: MSAA -> bloom -> ACES tone mapping.
- `src/fx/wake.ts` — surface foam wake, bow wave and slam spray. `src/audio.ts` — synthesised engine.
- Smallest-boat tuning: ~12 kn flat out on a displacement hull (no planing), slow gradual slow-down when
  the throttle is released, sluggish turning. Waves shove the hull sideways ("wallowing").
- **No capsizing:** righting torque stiffens past a soft roll/pitch limit and a hard stop caps the angle
  (36° roll / 28° pitch, adjustable under *Stability*). Hard manoeuvres in rough sea are violent, never fatal.
- `tests/physics.test.ts` — guards the feel: floats level, top speed, coasting, turn rate, and
  zig-zag torture runs in rough/storm seas that must never exceed the roll/pitch limits.

## Known limits (prototype)

- Only one boat so far: **Skipper 13** (4.0 m x 1.6 m skiff, `public/models/skipper13.glb`, 17k triangles).
  Boat data lives in `src/data/boats.ts`; physics numbers are scaled to this hull. Price / reputation /
  capacity fields are placeholders.
- Keyboard only (touch / gamepad planned), no collisions, no land, no missions, no save.
- Tuned by numbers and a software-rendered browser: **performance on real GPUs / phones is not yet measured.**

## Chapter 1: Georgetown (mission loop)

- Seven jobs from easy to hard (fishermen, friends, divers, fishing gear, rum, oil tanks, ice), unlocked by reputation.
- Take a job on the Georgetown harbour board, follow the arrow and beacon, slow down inside the buoys to unload.
- Fuel burns with the throttle; running dry means a tow ($60, job lost, reputation penalty).
- Slams and rough rides damage the load; pay and reputation scale with its condition.
- Progress (money, reputation, fuel) is saved in the browser. Game rules live in `src/game/missions.ts`.

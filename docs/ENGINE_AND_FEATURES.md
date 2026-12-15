# Skipper Inc. — Engine choice and feature plan

## 1. Recommendation

**Three.js (WebGL2) + TypeScript + Vite**, shipped as a static HTML5 build with the CrazyGames SDK.

### Why
CrazyGames only accepts HTML5/WebGL games, runs them in an iframe, and rewards fast loading
(plus a mobile-friendly build). That rules out native engines and favors a small, web-native stack.

| Option | Verdict |
|---|---|
| **Three.js + TS + Vite** | **Chosen.** Tiny runtime (~150 KB gz), full control over the ocean shader and boat physics, easy to keep the first download small, huge ecosystem, simple CrazyGames SDK integration. |
| Babylon.js | Strong alternative: built-in water material, GUI, physics plugins. Heavier (~1 MB+) and less control of custom ocean look. Pick this only if you prefer an all-in-one editor-style workflow. |
| Unity WebGL | Heavy builds, long load, poor on mobile browsers, painful for CrazyGames' loading-time expectations. Not recommended. |
| Godot 4 web | Workable but large wasm payload, threading/COOP-COEP headaches inside an iframe. Not recommended. |
| PlayCanvas | Good web engine, but editor is cloud-tied; code-first Three.js fits a repo-centered workflow better. |

> Verify current CrazyGames limits before locking budgets (initial download size, mobile
> requirements, SDK version). Targets below are conservative.

## 2. Technical stack

- **Language/build:** TypeScript, Vite, ESLint/Prettier, Vitest for pure-logic tests.
- **Rendering:** Three.js, custom shaders, post-processing (bloom, tone mapping, light fog).
- **Physics:** custom 3-DOF/6-DOF boat model (see §3). Optional Rapier (WASM) only for collisions with
  docks/rocks/other vessels. Fixed 60 Hz timestep with interpolation.
- **Audio:** Howler.js or WebAudio (engine RPM loop, waves, gulls, horn, ambient music). Audio starts
  after first user gesture.
- **UI:** HTML/CSS overlay for HUD and menus (crisp text, easy localization, accessible).
- **Assets:** glTF/GLB with Draco/Meshopt compression, KTX2/Basis textures, boats supplied as your
  rough images -> converted to low-poly 3D models (see §7).
- **Saves:** localStorage plus CrazyGames SDK data module (cloud save for logged-in users).
- **Platform:** CrazyGames SDK (init, `gameplayStart/Stop`, midgame + rewarded ads, user/data, happytime
  on milestones). Ads never interrupt a mission; offer rewarded ads for e.g. a free refuel or double payout.
- **Input:** keyboard (WASD/arrows, throttle detents), gamepad, touch (virtual wheel/slider, tilt optional).

### Performance budgets (initial targets)
- Initial load: **< 10 MB** (stream the rest), full game < 50 MB.
- 60 FPS on mid laptops, 30+ FPS on mid phones; automatic quality tiers (waves, shadows, resolution scale).
- Draw calls < 200, ocean tessellated by distance (clipmap/CDLOD style grid).

## 3. Realistic boat feel

The "feel" is the product. Plan a dedicated physics prototype first.

- **Hull model:** mass, inertia, drag (forward/lateral/yaw), planing transition (displacement -> planing
  speed raises lift, reduces drag, bow rises).
- **Buoyancy:** sample wave height at several hull points, apply per-point buoyancy -> pitch/roll/heave
  emerge naturally. CPU wave function must match the GPU shader exactly.
- **Propulsion:** throttle with inertia, engine RPM curve, torque -> thrust, prop walk, reverse.
  Outboard vs inboard vs twin-engine differences.
- **Steering:** rudder/outboard angle with speed-dependent authority, lateral skid when turning at
  speed, heel into turns; auto-centering wheel.
- **Environment forces:** wind pushing the hull/windage, current, wave slamming at speed (cargo/passenger
  comfort penalty).
- **Upgrade stats map to physics:** engine power, hull stability (roll damping), steering response,
  fuel efficiency, cargo/passenger capacity.
- **Camera:** chase cam with lag, speed-based FOV, look-ahead, optional cockpit/top-down.
- **Tuning tool:** in-game debug panel to live-edit physics parameters.

## 4. Ocean, weather, atmosphere

- **Waves:** sum of Gerstner waves (4-8 octaves) in vertex shader, wind-driven direction/amplitude.
  Optional FFT ocean for "high" quality tier.
- **Surface shading:** Fresnel reflection, sky/env reflection, subsurface scattering tint, depth-based
  color (shallows turquoise -> deep navy), foam from wave crests + wake + shoreline (depth-buffer).
- **Wake and spray:** ribbon/particle wake behind the hull, bow spray, engine foam, splash on slam.
- **Shore/islands:** heightmap-based depth map for water color and foam, low-poly islands, lighthouses.
- **Sky:** procedural sky (Preetham/Hosek or custom), sun, clouds, stars, moon.
- **Time of day:** dawn/day/sunset/night with boat lights, lighthouse beams, glowing port.
- **Weather states:** clear, overcast, wind, rain, fog, storm (+ lightning). State machine with
  blended transitions; weather affects wave height, visibility, handling, mission risk and payout.
- **Forecast UI:** radio/forecast lets players decide whether to accept a mission.

## 5. Gameplay systems

### Core loop
Accept mission -> load passengers/cargo -> navigate -> deliver -> payout (modified by speed, safety,
comfort, damage, fuel) -> spend on repairs/fuel/upgrades/boats -> reputation unlocks more.

### Missions (easy -> hard)
1. Drop fishermen at a fishing spot (short, low speed, stop within a zone).
2. Take friends to a nearby port (comfort matters, time window).
3. Divers to dive sites (precise stop, anchor/hold position in current).
4. Cargo runs: fishing gear, rum bottles (fragile), oil tanks (hazard), ice cubes (time-limited, melts).
5. Express/urgent deliveries (speed-critical, rough weather).
6. Luxury: millionaire parties, open-sea cruises, VIP fast transfers (top tier).

Mission variety comes from templates: **cargo/passenger type x route x time limit x weather x payout
modifiers x special rule** (fragile, melting, hazardous, comfort-sensitive, precision docking).

### Consequences
- **Fuel:** tank + consumption by RPM/load. Run dry -> mission aborted, towing penalty, return to port.
  Fuel gauge, refuel at port stations (price varies).
- **Damage:** hull integrity from collisions and wave slams; engine wear. Repairs cost money/time.
- **Passengers:** comfort meter (roll, slams, speed in rough sea, sudden turns). Low comfort -> tips drop.
- **Cargo:** per-type fragility/time/hazard; damage reduces payout.
- **Fail states:** out of fuel, sinking, mission timeout, cargo lost. Never hard game over: tow and debt
  system keeps the player progressing.

### Progression
- **Money ($)** and **Reputation** (visible bar on HUD). Reputation gates missions and boats.
- **Boat ladder:** small fishing boat -> bigger fishing/tour boat -> cargo launch -> fast cruiser ->
  luxury yacht (goal). Each with distinct handling, capacity, fuel and price.
- **Upgrades:** engine, hull/stability, steering, fuel tank, navigation (minimap/GPS range), comfort
  (passenger rating), cargo space, paint/cosmetics.
- **Ports:** Georgetown start hub (shop, shipyard, fuel, mission board, garage), other ports unlocked
  by reputation (names TBD).
- **Extras later:** daily contests, leaderboards (fastest delivery), achievements, random events
  (rescue, smugglers' chase, whales, floating debris), crew hires, tides.

## 6. UI / UX
- HUD: speed, throttle, fuel, hull health, passenger comfort, cargo condition, money, reputation bar,
  mission objective + compass/arrow, minimap, weather/time.
- Menus: mission board, shipyard/upgrade, garage, map, settings (graphics, audio, controls), save slots.
- Onboarding: first mission as a tutorial (throttle, steering, docking).
- Style: derive palette, fonts and mood from your three cover images (**not received yet — please re-send**).

## 7. Art pipeline
- Your rough boat images -> concept sheets -> low-poly stylized 3D models (Blender -> GLB, < 5k tris for
  small boats, < 20k for yacht). Optionally generate base meshes with an AI 3D tool then clean up.
- Stylized (not photoreal) look keeps load small, reads well on mobile, and the ocean shader carries the
  visual quality.
- Modular upgrade parts (engine, rails, cabin, lights) and color/livery via texture or material swap.

## 8. Architecture (proposed)
```
src/
  core/        game loop, fixed-step, state machine, events, save/load
  render/      scene, camera, post-processing, quality tiers
  ocean/       wave function (shared CPU/GPU), water shader, foam, wake
  sky/         sky, sun/moon, clouds, time of day
  weather/     weather state machine and effects
  boat/        hull physics, buoyancy, engine, steering, damage, fuel
  world/       map, ports, islands, collisions, navigation
  missions/    templates, generator, scoring, payout rules
  economy/     shop, upgrades, boat catalog
  ui/          HUD, menus (HTML/CSS)
  audio/       sound manager
  platform/    CrazyGames SDK wrapper (with local/dev stub)
public/        assets (glb, textures, audio)
docs/
```
Data-driven content (JSON): boats, upgrades, missions, weather, ports — so balancing needs no code changes.

## 9. Roadmap
1. **Prototype (boat feel):** ocean + one boat + buoyancy + steering + camera + debug tuning panel.
2. **Vertical slice:** Georgetown port, one fisherman mission, fuel, HUD, money/rep, save.
3. **Systems:** damage, passengers/cargo, mission templates, 3-4 mission types, shop/upgrades.
4. **World:** more ports/islands, weather + day/night, boat ladder.
5. **Polish:** audio, VFX, tutorial, mobile controls, performance tiers.
6. **CrazyGames:** SDK integration (ads, saves), QA, thumbnails/trailer, submit.

## 10. Open questions
- The three cover images and boat images did not arrive — please re-attach so palette/fonts can be set.
- Target devices: desktop only first, or mobile from day one? (Recommended: both, touch controls early.)
- Visual style: stylized low-poly (recommended) vs more realistic?
- Camera preference: third-person chase (recommended) vs top-down?
- Multiplayer: not planned; single-player only.

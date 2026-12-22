import '@fontsource/lilita-one/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/800.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { EngineAudio } from './audio';
import { BoatVisual } from './boat/boatVisual';
import { boatById, type BoatSpec } from './data/boats';
import { BoatPhysics } from './boat/physics';
import { ChaseCamera } from './camera';
import { Wake } from './fx/wake';
import { Game } from './game/game';
import { World } from './game/world';
import { buildBirds } from './game/birds';
import { PLACES } from './game/missions';
import { setLandSky } from './game/landMaterial';
import { BED_BOX } from './game/terrain';
import { Input } from './input';
import { Ocean } from './ocean/ocean';
import { updateWaves } from './ocean/waves';
import { SUN_DIR } from './palette';
import { DEFAULTS, P } from './params';
import { Sky } from './sky';
import { createDebug } from './ui/debug';
import { GameUi } from './ui/gameUi';
import { MapView } from './ui/mapView';
import { Weather } from './game/weather';
import { Traffic } from './fx/traffic';
import { Hud } from './ui/hud';

const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = `build ${__BUILD__}`;

const canvas = document.getElementById('game') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = P.exposure;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const sky = new Sky();
const ocean = new Ocean();
const world = new World();
ocean.setBed(world.bedTexture, BED_BOX.x0, BED_BOX.z0, BED_BOX.x1, BED_BOX.z1);
scene.add(sky.group, ocean.group, world.group);
const birds = buildBirds(Object.values(PLACES).map((p) => p.dock), world.perches);
scene.add(birds.group);
const traffic = new Traffic();
scene.add(traffic.group);
void traffic.start();

const sunDir = new THREE.Vector3(...SUN_DIR).normalize();
const sun = new THREE.DirectionalLight(0xfff0d0, 3.4);
sun.position.copy(sunDir).multiplyScalar(100);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 1, far: 500 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.35;
scene.add(sun, sun.target);
const pmrem = new THREE.PMREMGenerator(renderer);
let envTarget: THREE.WebGLRenderTarget | null = null;

const boat = new BoatPhysics();
let boatVisual: BoatVisual;
let boatMesh: THREE.Object3D;
let hullSent = false;
let gui: ReturnType<typeof createDebug> | undefined;
const wake = new Wake({ halfLength: 2.0, halfBeam: 0.7, sternZ: 2.05 });
scene.add(wake.points);

/** Put another boat in the water: model, physics hull, tuning, wake outline and ocean cut-out. */
const putBoat = (spec: BoatSpec) => {
  if (boatMesh) scene.remove(boatMesh);
  boatVisual = new BoatVisual(spec);
  boatMesh = boatVisual.root;
  scene.add(boatMesh);
  void boatVisual.load().then(() => boatMesh.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
  }));
  boat.setHull(spec);
  Object.assign(P, DEFAULTS, spec.tune, { waveScale: P.waveScale, choppiness: P.choppiness, waveSpeed: P.waveSpeed, windDir: P.windDir, windSpeed: P.windSpeed, cloudCover: P.cloudCover, exposure: P.exposure, bloom: P.bloom });
  wake.setHull(spec.wake);
  ocean.setHull(undefined);
  hullSent = false;
  gui?.controllersRecursive().forEach((c) => c.updateDisplay());
};

const chase = new ChaseCamera(innerWidth / innerHeight);
const input = new Input(canvas);

// HDR post-processing: MSAA scene -> bloom (only the sun and glints exceed the threshold) -> filmic tone map
const makeTarget = () => new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, makeTarget());
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, chase.camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), P.bloom, 0.6, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const hud = new Hud();
let ui: GameUi;
const game = new Game({
  toast: (m, k) => ui?.toast(m, k),
  teleportHome: () => resetBoat(),
  switchBoat: (b) => { putBoat(b); resetBoat(); },
  changed: () => ui?.rebuild(),
});
ui = new GameUi(game);
const mapView = new MapView(game);
putBoat(boatById(game.save.boat));
const audio = new EngineAudio();

let simTime = 0;
/** Sea state, wind and sky changed: refresh waves, sky cube, ocean uniforms and lighting. */
const onSea = () => {
  updateWaves();
  ocean.syncWaves();
  sky.setCover(P.cloudCover);
  sky.refreshNow(renderer);
  ocean.setSky(sky.cube.texture, sky.sunK, sky.over, P.windSpeed);
  sun.intensity = 3.4 * sky.sunK;
  wake.setLight(sky.sunK, sky.over);
  setLandSky(sky.sunK, sky.over);
  envTarget?.dispose();
  envTarget = pmrem.fromCubemap(sky.cube.texture);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.9;
};
const onVisuals = () => {
  renderer.toneMappingExposure = P.exposure;
  bloom.strength = P.bloom;
};
const resetBoat = () => {
  boat.reset(0, 0, 0, simTime);
  chase.snap(boat);
};
const weather = new Weather(P, Math.random, (msg, st) => ui.toast(msg, st === 'Rough' || st === 'Storm' ? 'bad' : 'info'));
gui = createDebug({
  onSea,
  onReset: resetBoat,
  onVisuals,
  onTestFunds: () => {
    game.save.rep = Math.max(game.save.rep, 30);
    game.save.money = Math.max(game.save.money, 5000);
    game.persist();
    ui.rebuild();
    ui.toast('Test funds added: reputation 30, $5000', 'good');
  },
  onTestRescue: () => {
    if (game.forceRescue()) ui.toast('Rescue call added to the job board', 'good');
    else ui.toast('Moor at a harbour first (job board open), then press the button', 'bad');
  },
  onTestTraffic: (on) => {
    traffic.enabled = on;
    if (!on) for (const c of traffic.group.children) c.visible = false;
  },
  onTestBoatAhead: () => {
    if (traffic.placeAhead(boat.pos.x, boat.pos.z, boat.heading)) ui.toast('A boat is crossing right ahead', 'info');
    else ui.toast('Traffic boats are still loading', 'bad');
  },
  onTestShowAll: (on) => {
    game.showAll = on;
    ui.rebuild();
  },
}, weather);
gui.close();
resetBoat();
onSea();

const startEl = document.getElementById('start')!;
let started = false;
const start = () => {
  if (started) return;
  started = true;
  startEl.classList.add('hide');
  audio.start();
};
startEl.addEventListener('click', start);
addEventListener('keydown', start);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  chase.camera.aspect = innerWidth / innerHeight;
  chase.camera.updateProjectionMatrix();
});

const fwd = new THREE.Vector3();
const right = new THREE.Vector3();
let last = performance.now();
let hudTimer = 0;

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (started) {
    simTime += dt * P.waveSpeed;
    if (weather.update(dt)) onSea();

    for (const code of input.takePressed()) {
      if (code === 'KeyR') { if (game.phase !== 'sailing' && game.phase !== 'result') resetBoat(); }
      else if (code === 'KeyT') game.callTow();
      else if (code === 'Space' || code === 'KeyX') boat.throttle = 0;
      else if (code === 'KeyN') audio.toggleMute();
      else if (code === 'KeyM') mapView.toggle();
      else if (code === 'Escape') { if (mapView.open) mapView.toggle(false); else if (game.phase === 'dock') game.castOff(); }
      else if (code === 'KeyH') document.querySelector('.lil-gui.autoPlace')?.classList.toggle('hidden-gui');
    }
    // no fuel, no thrust: the lever drops to idle and the engine stays dead
    if (!game.engineOk) boat.throttle = 0;
    boat.control(dt, game.engineOk ? input.throttleDir : 0, input.steerTarget);
    boat.step(dt, simTime);
    const heading = fwd.set(0, 0, -1).applyQuaternion(boat.quat).setY(0).normalize();
    const contact = world.collide(boat.pos, boat.vel, heading, dt, boatVisual.spec.fit);
    if (contact.impact > 0) game.impact(contact.impact);
    const rm = game.phase === 'sailing' ? game.mission?.rescue : undefined;
    traffic.setDistress(rm?.boat ? rm.spot.dock : null);
    traffic.update(dt, simTime, boat.pos.x, boat.pos.z, wake);
    const crash = game.phase === 'dock' ? 0 : traffic.collide(boat.pos, boat.vel, heading, boatVisual.spec.fit);
    if (crash > 0) game.collision(crash);
    game.scrape(contact.scrape, Math.hypot(boat.vel.x, boat.vel.z), dt);
    game.update(dt, { x: boat.pos.x, z: boat.pos.z, speed: Math.hypot(boat.vel.x, boat.vel.z), throttle: boat.throttle, slam: boat.slam, comfort: boat.comfort });
    ui.arrowDeg = (((game.bearing - boat.heading) * 180) / Math.PI);
    world.showMarker(game.phase === 'sailing' || game.phase === 'free' ? game.target : undefined);
    world.update(simTime, boat.pos.x, boat.pos.z);
    birds.update(dt, simTime, boat.pos.x, boat.pos.z, Math.hypot(boat.vel.x, boat.vel.z));
    mapView.update(boat.pos.x, boat.pos.z, boat.heading);
    input.relaxLook(dt);
  }

  // visuals
  sun.target.position.copy(boat.pos);
  sun.position.copy(boat.pos).addScaledVector(sunDir, 200);
  boatMesh.position.copy(boat.pos);
  boatMesh.quaternion.copy(boat.quat);
  boatVisual.setPassengers(game.crewAboard);
  boatVisual.setCargo(game.cargoAboard);
  boatVisual.update(dt, boat.steer, boat.rpm, boat.throttle);
  fwd.set(0, 0, -1).applyQuaternion(boat.quat).setY(0).normalize();
  right.set(1, 0, 0).applyQuaternion(boat.quat).setY(0).normalize();
  if (started) {
    wake.update({ dt, t: simTime, pos: boat.pos, fwd, right, speed: Math.abs(boat.forwardSpeed), planing: boat.planing, slam: boat.slam, throttle: boat.throttle, sea: P.waveScale });
  }
  chase.update(dt, simTime, boat, input.look);
  wake.setView(renderer, chase.camera);
  if (boatVisual.hull && !hullSent) {
    ocean.setHull(boatVisual.hull);
    hullSent = true;
  }
  ocean.setBoatMatrix(boatMesh);
  const cp = chase.camera.position;
  ocean.update(simTime, cp);
  sky.update(cp, simTime, renderer);
  audio.update(boat.rpm, Math.abs(boat.forwardSpeed), boat.slam);

  hudTimer += dt;
  if (hudTimer > 0.05) {
    hudTimer = 0;
    // significant wave height estimate: crest-to-trough of the main swell plus its harmonics
    hud.update(boat, P.waveScale * 2.2);
    ui.update(chase.camera, Math.hypot(boat.vel.x, boat.vel.z));
  }

  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// handy for automated checks
(window as unknown as { __skipper: unknown }).__skipper = { THREE, traffic, boat, P, input, onSea, onVisuals, get boatVisual() { return boatVisual; }, ocean, chase, game, world, birds, putBoat, boatById };

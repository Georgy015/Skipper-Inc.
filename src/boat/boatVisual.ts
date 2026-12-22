import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BoatSpec } from '../data/boats';
import { P } from '../params';
import { buildBoat } from './boatModel';
import { SkipperRig, type SkipperSeat } from './skipperPose';
import { CHARACTERS } from '../data/characters';

/** Some hosts (e.g. the preview page) cannot serve .glb: the hosted build ships base64 text copies. */
export async function loadGltf(path: string) {
  const loader = new GLTFLoader();
  if (import.meta.env.VITE_MODEL_B64 === '1') {
    const text = (await (await fetch(import.meta.env.BASE_URL + path + '.b64.txt')).text()).trim();
    const bin = atob(text);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return loader.parseAsync(bytes.buffer, '');
  }
  return loader.loadAsync(import.meta.env.BASE_URL + path);
}

const cargoModels = new Map<string, Promise<THREE.Object3D>>();
/** Crate models are loaded once and cloned (clones share geometry and materials). */
function loadCrate(path: string): Promise<THREE.Object3D> {
  let m = cargoModels.get(path);
  if (!m) {
    m = loadGltf(path).then((g) => g.scene);
    cargoModels.set(path, m);
  }
  return m;
}
const CRATES: Record<'cargo' | 'hazard', string> = { cargo: 'models/cargo.glb', hazard: 'models/dangerous_cargo.glb' };

/** The boat's 3D body: a GLB hull with a turning wheel, a swinging outboard and a spinning propeller. */
export class BoatVisual {
  /** Origin = centre of mass, axes = game axes (+X right, +Y up, -Z forward). */
  readonly root = new THREE.Group();
  private wheel?: THREE.Object3D;
  private outboard?: THREE.Object3D;
  private rudder?: THREE.Object3D;
  private propeller?: THREE.Object3D;
  private propAngle = 0;
  private mixer?: THREE.AnimationMixer;
  private rig?: SkipperRig;
  private speed01 = 0;
  skipper?: THREE.Object3D;
  private readonly passengers = new Map<string, { obj: THREE.Object3D; mixer?: THREE.AnimationMixer; rig?: SkipperRig; seat?: SkipperSeat; hipsY: number }>();
  private readonly loading = new Set<string>();
  private crew: string[] = [];
  loaded = false;
  /** Hull footprint used by the ocean shader to cut water out of the boat's interior. */
  hull?: HullProfile;

  constructor(readonly spec: BoatSpec) {
    // placeholder until the GLB arrives (and fallback if it fails)
    const ph = buildBoat();
    ph.name = 'placeholder';
    ph.scale.setScalar(spec.lengthM / 6.2);
    this.root.add(ph);
  }

  async load(): Promise<void> {
    // Some hosts (e.g. the preview page) cannot serve .glb: the hosted build ships a base64 text copy.
    try {
      const gltf = await loadGltf(this.spec.model);
      const model = gltf.scene;
      model.rotation.y = this.spec.modelYaw;
      // shift so the centre of mass sits at the group origin
      const c = new THREE.Vector3(...this.spec.comInModel).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.spec.modelYaw);
      model.position.copy(c).negate();
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.frustumCulled = false;
      });
      this.wheel = model.getObjectByName(this.spec.nodes.wheel) ?? undefined;
      this.outboard = this.spec.nodes.outboard ? model.getObjectByName(this.spec.nodes.outboard) ?? undefined : undefined;
      this.rudder = this.spec.nodes.rudder ? model.getObjectByName(this.spec.nodes.rudder) ?? undefined : undefined;
      this.propeller = model.getObjectByName(this.spec.nodes.propeller) ?? undefined;
      if (this.spec.design) applyDesign(model, this.spec.design, [this.wheel, this.outboard, this.propeller]);
      this.hull = buildHullProfile(model, [this.wheel, this.outboard], this.spec.hullMask);
      this.root.remove(this.root.getObjectByName('placeholder')!);
      this.root.add(model);
      this.loaded = true;
      void this.loadSkipper();
    } catch (err) {
      console.warn('Boat model failed to load, keeping placeholder', err);
    }
  }

  /** Luka, the skipper: stands behind the helm and plays his idle loop. */
  private async loadSkipper(): Promise<void> {
    try {
      const gltf = await loadGltf('models/luka.glb');
      const luka = gltf.scene;
      luka.name = 'Luka';
      luka.rotation.y = Math.PI; // the model faces +Z, the bow is -Z
      const seat = this.spec.skipper;
      // the model's hips stand 0.96 m above its feet: set him down so his hips land where the seat says
      luka.position.set(seat.hips.x, seat.hips.y - 0.96, seat.hips.z);
      luka.rotation.y = Math.PI + seat.yaw;
      luka.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.frustumCulled = false;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      this.root.add(luka);
      if (gltf.animations.length) {
        // seated: the pose code drives the limbs and spine, so only the head and hip bob keep their keys
        const clip = gltf.animations[0];
        clip.tracks = clip.tracks.filter((t) => /^(Head|Hips)\.position|^Head\./.test(t.name));
        this.mixer = new THREE.AnimationMixer(luka);
        this.mixer.clipAction(clip).play();
      }
      this.rig = new SkipperRig(luka, this.root, seat, this.wheel);
      this.skipper = luka;
    } catch (err) {
      console.warn('Skipper model failed to load', err);
    }
  }

  private cargoKind: 'cargo' | 'hazard' | null = null;
  private cargoGroup?: THREE.Group;

  /** Crates strapped on deck: ordinary or dangerous cargo, or none (null). */
  setCargo(kind: 'cargo' | 'hazard' | null): void {
    if (kind === this.cargoKind) return;
    this.cargoKind = kind;
    if (this.cargoGroup) {
      this.root.remove(this.cargoGroup);
      this.cargoGroup = undefined;
    }
    if (!kind) return;
    const group = new THREE.Group();
    this.cargoGroup = group;
    this.root.add(group);
    void loadCrate(CRATES[kind]).then((proto) => {
      if (this.cargoGroup !== group) return; // changed again while loading
      const spots = kind === 'hazard' ? this.spec.cargoSpots.slice(0, 2) : this.spec.cargoSpots;
      for (const sp of spots) {
        const crate = proto.clone(true);
        crate.position.set(sp.x, sp.y, sp.z);
        crate.rotation.y = sp.yaw;
        crate.scale.setScalar(sp.scale);
        crate.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.frustumCulled = false;
          }
        });
        group.add(crate);
      }
    }).catch((err) => console.warn('Cargo model failed to load', err));
  }

  /** Who is aboard right now (character ids, in order). Models load the first time they are needed. */
  setPassengers(ids: string[]): void {
    if (ids.length === this.crew.length && ids.every((id, i) => id === this.crew[i])) return;
    this.crew = [...ids];
    this.applyPassengers();
    for (const id of ids) if (!this.passengers.has(id) && !this.loading.has(id)) void this.loadPassenger(id);
  }

  private applyPassengers(): void {
    for (const [id, p] of this.passengers) {
      const slot = this.crew.indexOf(id);
      const seat = this.spec.passengerSeats[slot];
      p.obj.visible = slot >= 0 && !!seat;
      if (!p.obj.visible) continue;
      p.obj.position.set(seat.hips.x, seat.hips.y - p.hipsY, seat.hips.z);
      p.obj.rotation.y = Math.PI + seat.yaw; // the models face +Z, the bow is -Z
      if (p.seat !== seat) {
        p.seat = seat;
        p.rig = new SkipperRig(p.obj, this.root, seat);
      }
    }
  }

  private async loadPassenger(id: string): Promise<void> {
    const spec = CHARACTERS[id];
    if (!spec) return;
    this.loading.add(id);
    try {
      const gltf = await loadGltf(spec.model);
      const obj = gltf.scene;
      obj.name = spec.name;
      obj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.frustumCulled = false;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });
      obj.updateMatrixWorld(true);
      const hipsBone = obj.getObjectByName('Hips');
      const hipsY = hipsBone ? hipsBone.getWorldPosition(new THREE.Vector3()).y - obj.getWorldPosition(new THREE.Vector3()).y : 0.95;
      let mixer: THREE.AnimationMixer | undefined;
      if (gltf.animations.length) {
        mixer = new THREE.AnimationMixer(obj);
        const clip = gltf.animations[0];
        clip.tracks = clip.tracks.filter((t) => /^(Head|Hips)\.position|^Head\./.test(t.name));
        const action = mixer.clipAction(clip);
        action.time = Math.random() * gltf.animations[0].duration; // so two men never sway in step
        action.play();
      }
      this.root.add(obj);
      this.passengers.set(id, { obj, mixer, hipsY });
      this.applyPassengers();
    } catch (err) {
      console.warn('Passenger model failed to load', id, err);
    } finally {
      this.loading.delete(id);
    }
  }

  update(dt: number, steer: number, rpm: number, throttle: number): void {
    this.mixer?.update(dt);
    this.speed01 += (Math.min(1, Math.abs(throttle)) - this.speed01) * Math.min(1, dt * 2);
    if (this.wheel) this.wheel.rotation[this.spec.wheelAxis] = (this.spec.wheelAxis === 'y' ? -steer : steer) * this.spec.wheelLock; // clockwise from above = starboard
    if (this.outboard) this.outboard.rotation.y = (steer * P.maxSteerDeg * Math.PI) / 180; // thrust swings to port for a right turn
    if (this.rudder) this.rudder.rotation.y = steer * 0.5; // rudder blade swings with the wheel
    if (this.propeller) {
      const spin = Math.abs(throttle) > 0.02 ? 12 + rpm * 70 : 3;
      this.propAngle += spin * dt * (throttle < -0.02 ? -1 : 1);
      this.propeller.rotation.x = this.propAngle;
    }
    for (const p of this.passengers.values()) {
      if (!p.obj.visible) continue;
      p.mixer?.update(dt);
      p.rig?.update(dt, 0, this.speed01);
    }
    this.rig?.update(dt, steer, this.speed01); // after the wheel turns, so the hands follow it
  }
}

export const HULL_SAMPLES = 48;

/** Half-width of the hull's open interior along the boat, in the boat's own (game-axis) frame. */
export interface HullProfile {
  halfWidth: Float32Array; // HULL_SAMPLES values
  z0: number; // boat-local z of sample 0
  dz: number; // spacing between samples
}

/**
 * Measures the open hull from the model's vertices. The ocean shader discards every water pixel whose
 * position falls inside this footprint (at any height), so waves can never paint over the floor and
 * benches, however rough the sea or low the boat sits. The sea outside the hull is untouched.
 */
function buildHullProfile(model: THREE.Object3D, skip: (THREE.Object3D | undefined)[], opt: BoatSpec['hullMask']): HullProfile | undefined {
  const BIN = 0.1;
  const bins = new Map<number, number>(); // slice index -> widest |z| of the upper hull
  let xMin = Infinity;
  let xMax = -Infinity;
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const toModel = new THREE.Matrix4();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let a: THREE.Object3D | null = m; a; a = a.parent) if (skip.includes(a)) return;
    const pos = m.geometry.getAttribute('position');
    toModel.multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
      if (v.y < opt.yMin) continue; // gunwale zone only
      const k = Math.round(v.x / BIN);
      bins.set(k, Math.max(bins.get(k) ?? 0, Math.abs(v.z)));
      xMin = Math.min(xMin, v.x);
      xMax = Math.max(xMax, v.x);
    }
  });
  if (bins.size < 8) return undefined;

  // close gaps left by sparse vertices: each slice takes the widest of its neighbours (+-0.2 m)
  const INSET = opt.inset;
  const kLo = Math.ceil(Math.max(xMin, -opt.xLimit) / BIN);
  const kHi = Math.floor(Math.min(xMax, opt.xLimit) / BIN);
  const widthAtModelX = (x: number): number => {
    const k = Math.round(x / BIN);
    if (k < kLo || k > kHi) return 0;
    let w = 0;
    for (let d = -2; d <= 2; d++) w = Math.max(w, bins.get(k + d) ?? 0);
    return w > 0 ? Math.min(opt.maxHalf, Math.max(0.05, w - INSET)) : 0;
  };

  // resample along the boat's own forward axis (root-local z)
  const parent = new THREE.Matrix4().copy(model.matrix); // model -> boat root
  const toModelFromRoot = new THREE.Matrix4().copy(parent).invert();
  const lo = new THREE.Vector3(kLo * BIN, 0, 0).applyMatrix4(parent).z;
  const hi = new THREE.Vector3(kHi * BIN, 0, 0).applyMatrix4(parent).z;
  const z0 = Math.min(lo, hi);
  const z1 = Math.max(lo, hi);
  const dz = (z1 - z0) / (HULL_SAMPLES - 1);
  const halfWidth = new Float32Array(HULL_SAMPLES);
  for (let i = 0; i < HULL_SAMPLES; i++) {
    const mx = v.set(0, 0, z0 + i * dz).applyMatrix4(toModelFromRoot).x;
    halfWidth[i] = widthAtModelX(mx);
  }
  return { halfWidth, z0, dz };
}

type Design = NonNullable<BoatSpec['design']>;
const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Re-paints the boat and reshapes the bow so it has its own silhouette and colours. */
export function applyDesign(model: THREE.Object3D, d: Design, moving: (THREE.Object3D | undefined)[]): void {
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const toModel = new THREE.Matrix4();
  const fromModel = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const done = new Set<THREE.BufferGeometry>();
  const paint: Record<string, THREE.Color> = { Atlantic: new THREE.Color(d.hullColor), Graphite: new THREE.Color(d.cowlColor) };
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    // livery (clone so shared materials are not changed elsewhere)
    const recolor = (mat: THREE.Material): THREE.Material => {
      const c = paint[mat.name];
      if (!c) return mat;
      const n = mat.clone();
      (n as THREE.MeshStandardMaterial).color.copy(c);
      return n;
    };
    m.material = Array.isArray(m.material) ? m.material.map(recolor) : recolor(m.material);
    // hull warp: only parts that are fixed to the hull (not wheel / outboard / propeller)
    for (let a: THREE.Object3D | null = m; a; a = a.parent) if (moving.includes(a)) return;
    if (done.has(m.geometry)) return;
    done.add(m.geometry);
    toModel.multiplyMatrices(inv, m.matrixWorld);
    fromModel.copy(toModel).invert();
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
      const bow = sstep(0.6, 2.0, v.x);
      v.z *= 1 - d.bowNarrow * bow;
      v.y += d.bowSheer * sstep(0.3, 2.0, v.x) * sstep(0.1, 0.5, v.y);
      if (v.x > 0) v.x *= d.bowStretch;
      v.applyMatrix4(fromModel);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
    m.geometry.computeVertexNormals();
    m.geometry.computeBoundingSphere();
  });
  // keep the helm where it was relative to the (stretched) deck
  for (const n of moving) if (n && n.position.x > 0) n.position.x *= d.bowStretch;
}

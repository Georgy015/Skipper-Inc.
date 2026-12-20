import * as THREE from 'three';
import { BED_BOX, depthAt } from '../game/terrain';
import { PLACES } from '../game/missions';
import { RESCUE_SPOTS } from '../game/rescue';
import { waterHeight } from '../ocean/waves';
import { P } from '../params';
import { COVE_67, SKIPPER_13, type BoatSpec } from '../data/boats';
import { applyDesign, loadGltf } from '../boat/boatVisual';
import type { HullFit } from '../game/world';
import { WakeEmitter, type Wake } from './wake';

// ---- a coarse chart of the sea lanes: where a boat may sail, found once ----------------------------

const CELL = 15;
const GW = Math.round((BED_BOX.x1 - BED_BOX.x0) / CELL);
const GH = Math.round((BED_BOX.z1 - BED_BOX.z0) / CELL);
const SAFE_DEPTH = 3.5;
const PORT_CLEAR = 90; // traffic keeps out of the harbour mouths

let freeGrid: Uint8Array | undefined;
function lanes(): Uint8Array {
  if (freeGrid) return freeGrid;
  const deep = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) deep[j * GW + i] = depthAt(BED_BOX.x0 + (i + 0.5) * CELL, BED_BOX.z0 + (j + 0.5) * CELL) >= SAFE_DEPTH ? 1 : 0;
  const g = new Uint8Array(GW * GH);
  const docks = Object.values(PLACES).map((p) => p.dock);
  for (let j = 1; j < GH - 1; j++) {
    for (let i = 1; i < GW - 1; i++) {
      const k = j * GW + i;
      if (!(deep[k] && deep[k - 1] && deep[k + 1] && deep[k - GW] && deep[k + GW])) continue;
      const x = BED_BOX.x0 + (i + 0.5) * CELL;
      const z = BED_BOX.z0 + (j + 0.5) * CELL;
      if (docks.some((d) => Math.hypot(d.x - x, d.z - z) < PORT_CLEAR)) continue;
      const q = CELL * 0.5;
      if (depthAt(x - q, z - q) < 3 || depthAt(x + q, z - q) < 3 || depthAt(x - q, z + q) < 3 || depthAt(x + q, z + q) < 3) continue;
      g[k] = 1;
    }
  }
  freeGrid = g;
  return g;
}

const cellOf = (x: number, z: number): number => {
  const i = Math.floor((x - BED_BOX.x0) / CELL);
  const j = Math.floor((z - BED_BOX.z0) / CELL);
  return i < 0 || j < 0 || i >= GW || j >= GH ? -1 : j * GW + i;
};
const isFree = (x: number, z: number): boolean => {
  const k = cellOf(x, z);
  return k >= 0 && lanes()[k] === 1;
};
const lineClear = (ax: number, az: number, bx: number, bz: number): boolean => {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 5);
  for (let s = 1; s < n; s++) {
    const x = ax + ((bx - ax) * s) / n;
    const z = az + ((bz - az) * s) / n;
    if (!isFree(x, z) || depthAt(x, z) < 3) return false;
  }
  return true;
};

/** A* over the lane chart, then straightened: a short list of waypoints, or undefined if there is no way. */
export function findRoute(ax: number, az: number, bx: number, bz: number): [number, number][] | undefined {
  const g = lanes();
  const s = cellOf(ax, az);
  const e = cellOf(bx, bz);
  if (s < 0 || e < 0 || !g[s] || !g[e]) return undefined;
  const gs = new Float32Array(GW * GH).fill(Infinity);
  const from = new Int32Array(GW * GH).fill(-1);
  const closed = new Uint8Array(GW * GH);
  const ei = e % GW;
  const ej = (e / GW) | 0;
  const h = (k: number) => Math.hypot((k % GW) - ei, ((k / GW) | 0) - ej);
  // binary heap of [f, cell]
  const heap: [number, number][] = [[h(s), s]];
  gs[s] = 0;
  const push = (it: [number, number]) => {
    heap.push(it);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heap[p][0] <= heap[c][0]) break;
      [heap[p], heap[c]] = [heap[c], heap[p]];
      c = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let m = c;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === c) break;
        [heap[m], heap[c]] = [heap[c], heap[m]];
        c = m;
      }
    }
    return top;
  };
  let found = false;
  while (heap.length) {
    const [, k] = pop();
    if (closed[k]) continue;
    closed[k] = 1;
    if (k === e) {
      found = true;
      break;
    }
    const ci = k % GW;
    const cj = (k / GW) | 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
        const n = nj * GW + ni;
        if (!g[n] || closed[n]) continue;
        if (di && dj && (!g[cj * GW + ni] || !g[nj * GW + ci])) continue; // no cutting corners
        const cost = gs[k] + (di && dj ? 1.414 : 1);
        if (cost < gs[n]) {
          gs[n] = cost;
          from[n] = k;
          push([cost + h(n), n]);
        }
      }
    }
  }
  if (!found) return undefined;
  const cells: [number, number][] = [];
  for (let k = e; k !== -1; k = from[k]) cells.push([BED_BOX.x0 + ((k % GW) + 0.5) * CELL, BED_BOX.z0 + (((k / GW) | 0) + 0.5) * CELL]);
  cells.reverse();
  // string pulling: skip every waypoint that can be bypassed in a straight line
  const out: [number, number][] = [];
  let a: [number, number] = [ax, az];
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !lineClear(a[0], a[1], cells[j][0], cells[j][1])) j--;
    out.push(cells[j]);
    a = cells[j];
    i = j + 1;
  }
  return out;
}

// ---- the boats ------------------------------------------------------------------------------------

interface Kind {
  spec: BoatSpec;
  radius: number; // collision circle
  half: number; // circle centres sit this far ahead / astern of the middle
  cruise: number; // m/s
  turn: number; // rad/s
  ride: number; // height of the model origin above the water
  design?: BoatSpec['design'];
}

const KINDS: Kind[] = [
  { spec: SKIPPER_13, radius: 0.95, half: 0.8, cruise: 5.5, turn: 0.55, ride: 0.1, design: { ...SKIPPER_13.design!, hullColor: '#2b6cb0' } },
  { spec: SKIPPER_13, radius: 0.95, half: 0.8, cruise: 6.2, turn: 0.55, ride: 0.1, design: { ...SKIPPER_13.design!, hullColor: '#2f8f5b' } },
  { spec: COVE_67, radius: 1.3, half: 2.0, cruise: 6.8, turn: 0.35, ride: 0.37 },
  { spec: COVE_67, radius: 1.3, half: 2.0, cruise: 6.0, turn: 0.35, ride: 0.37 },
];

interface Craft {
  k: Kind;
  obj: THREE.Group;
  x: number;
  z: number;
  heading: number; // radians, 0 = north, clockwise
  speed: number;
  path: [number, number][];
  wait: number; // idling in the water
  halt: number; // stopped after a collision
  pitch: number;
  roll: number;
  visible: boolean;
  parked: boolean; // nowhere safe to sail: stays out of the scene
  emitter: WakeEmitter;
}

const wrap = (a: number): number => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/** A few other boats running between the open-water spots; bump into one and it costs you. */
export class Traffic {
  readonly group = new THREE.Group();
  enabled = true;
  private readonly crafts: Craft[] = [];
  private readonly cache = new Map<string, THREE.Object3D>();
  private readonly rnd: () => number;
  /** A boat in trouble, drifting at a rescue spot: listing, with a smoke signal and a flare. */
  private distress?: { obj: THREE.Group; fx: THREE.Group; flare: THREE.Mesh; x: number; z: number; spin: number };
  private distressAt: { x: number; z: number } | null = null;

  constructor(rnd: () => number = Math.random) {
    this.rnd = rnd;
    this.group.visible = true;
  }

  /** Loads the models (each type once, then cloned) and puts the boats to sea. */
  async start(): Promise<void> {
    for (const k of KINDS) {
      try {
        const key = k.spec.id + (k.design?.hullColor ?? '');
        let proto = this.cache.get(key);
        if (!proto) {
          const gltf = await loadGltf(k.spec.model);
          const model = gltf.scene;
          model.rotation.y = k.spec.modelYaw;
          const c = new THREE.Vector3(...k.spec.comInModel).applyAxisAngle(new THREE.Vector3(0, 1, 0), k.spec.modelYaw);
          model.position.copy(c).negate();
          const moving = [k.spec.nodes.wheel, k.spec.nodes.outboard, k.spec.nodes.propeller].map((n) => (n ? model.getObjectByName(n) ?? undefined : undefined));
          if (k.design) applyDesign(model, k.design, moving);
          proto = model;
          this.cache.set(key, proto);
        }
        const obj = new THREE.Group();
        obj.rotation.order = 'YXZ';
        obj.add(proto.clone(true));
        obj.visible = false;
        this.group.add(obj);
        const craft: Craft = { k, obj, x: 0, z: 0, heading: this.rnd() * Math.PI * 2, speed: 0, path: [], wait: 0, halt: 0, pitch: 0, roll: 0, visible: false, parked: false, emitter: new WakeEmitter() };
        // start at an open-water spot of its own
        const spots = RESCUE_SPOTS.filter((s) => isFree(s.x, s.z) && !this.crafts.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 200));
        const s = spots[Math.floor(this.rnd() * spots.length)];
        if (s) {
          craft.x = s.x;
          craft.z = s.z;
          this.newRoute(craft);
        } else craft.parked = true;
        this.crafts.push(craft);
      } catch (err) {
        console.warn('Traffic boat failed to load', err);
      }
    }
  }

  /** Show (or remove, with null) the boat in trouble at a rescue spot. */
  setDistress(at: { x: number; z: number } | null): void {
    this.distressAt = at;
    if (!at) {
      if (this.distress) {
        this.distress.obj.visible = false;
        this.distress.fx.visible = false;
      }
      return;
    }
    if (!this.distress) {
      const proto = this.cache.values().next().value as THREE.Object3D | undefined;
      if (!proto) return; // models still loading
      const obj = new THREE.Group();
      obj.rotation.order = 'YXZ';
      obj.add(proto.clone(true));
      const fx = new THREE.Group();
      const smoke = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 3.2, 40, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x4a4a4a, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide, fog: true }),
      );
      smoke.position.y = 22;
      const flare = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: 0xff3b1f }));
      flare.position.y = 3.2;
      fx.add(smoke, flare);
      this.group.add(obj, fx);
      this.distress = { obj, fx, flare, x: at.x, z: at.z, spin: this.rnd() * 6 };
    }
    const d = this.distress;
    if (d.x !== at.x || d.z !== at.z) {
      d.x = at.x;
      d.z = at.z;
      d.spin = this.rnd() * 6;
    }
  }

  private poseDistress(t: number, px: number, pz: number): void {
    const d = this.distress;
    if (!d || !this.distressAt) return;
    const far = Math.hypot(d.x - px, d.z - pz);
    const show = this.enabled && far < 1400;
    d.obj.visible = show;
    d.fx.visible = show;
    if (!show) return;
    const hb = waterHeight(d.x + Math.sin(d.spin) * 1.6, d.z - Math.cos(d.spin) * 1.6, t);
    const hs = waterHeight(d.x - Math.sin(d.spin) * 1.6, d.z + Math.cos(d.spin) * 1.6, t);
    const h = (hb + hs) / 2;
    d.obj.position.set(d.x, h - 0.15, d.z);
    d.obj.rotation.set(-0.1 + Math.atan2(hb - hs, 3.2) * 0.6, -d.spin, 0.28);
    d.fx.position.set(d.x, h, d.z);
    (d.flare.material as THREE.MeshBasicMaterial).color.setHex(Math.sin(t * 7) > 0 ? 0xff3b1f : 0xffa04a);
  }

  private newRoute(c: Craft): void {
    const options = RESCUE_SPOTS.filter((s) => {
      const d = Math.hypot(s.x - c.x, s.z - c.z);
      return d > 350 && d < 1500 && isFree(s.x, s.z);
    }).sort(() => this.rnd() - 0.5);
    for (const s of options.slice(0, 4)) {
      const route = findRoute(c.x, c.z, s.x, s.z);
      if (route && route.length) {
        c.path = route;
        return;
      }
    }
    c.path = [];
    c.wait = 20;
  }

  /** Test helper: drop a boat in the player's way. Returns false if no boat is ready. */
  placeAhead(x: number, z: number, heading: number): boolean {
    const c = this.crafts[0];
    if (!c) return false;
    c.x = x + Math.sin(heading) * 45;
    c.z = z - Math.cos(heading) * 45;
    c.heading = heading + Math.PI / 2;
    c.speed = 0;
    c.halt = 0;
    c.wait = 0;
    c.path = [[c.x + Math.sin(c.heading) * 300, c.z - Math.cos(c.heading) * 300]];
    return true;
  }

  update(dt: number, t: number, px: number, pz: number, wake?: Wake): void {
    this.poseDistress(t, px, pz);
    const stormy = P.waveScale > 2.0;
    for (const c of this.crafts) {
      const far = Math.hypot(c.x - px, c.z - pz);
      const sheltered = stormy && far > 100; // the rest ride out the storm in port
      const live = this.enabled && !sheltered && !c.parked;
      if (live) this.drive(c, dt, px, pz);
      const show = this.enabled && !sheltered && far < 700 && !c.parked;
      if (show !== c.visible) {
        c.visible = show;
        c.obj.visible = show;
      }
      if (show) {
        this.pose(c, t, dt);
        if (wake && far < 260) this.leaveWake(wake, c, dt, t);
      }
    }
  }

  private drive(c: Craft, dt: number, px: number, pz: number): void {
    const fx = Math.sin(c.heading);
    const fz = -Math.cos(c.heading);
    c.halt = Math.max(0, c.halt - dt);
    let target = c.k.cruise;
    let steer = 0;
    if (c.halt > 0 || c.wait > 0) {
      target = 0;
      if (c.halt <= 0) c.wait -= dt;
      if (c.wait <= 0 && c.halt <= 0 && !c.path.length) this.newRoute(c);
    } else if (c.path.length) {
      const [wx, wz] = c.path[0];
      if (Math.hypot(wx - c.x, wz - c.z) < 30 + c.k.cruise * 2) {
        c.path.shift();
        if (!c.path.length) c.wait = 25 + this.rnd() * 30;
      } else {
        const want = Math.atan2(wx - c.x, -(wz - c.z));
        const dh = wrap(want - c.heading);
        steer = Math.max(-1, Math.min(1, dh * 2)) * c.k.turn;
        target *= 1 - 0.6 * Math.min(1, Math.abs(dh));
      }
    } else {
      target = 0;
      c.wait = 5;
    }
    // keep clear of the player and of each other: slow down and bear to starboard
    const others: [number, number][] = [[px, pz]];
    for (const o of this.crafts) if (o !== c && o.visible) others.push([o.x, o.z]);
    for (const [ox, oz] of others) {
      const rx = ox - c.x;
      const rz = oz - c.z;
      const d = Math.hypot(rx, rz);
      if (d > 55 || d < 1) continue;
      if ((rx * fx + rz * fz) / d > 0.5) {
        target = Math.min(target, c.k.cruise * Math.max(0.05, (d - 14) / 41));
        steer += c.k.turn * 0.8;
      }
    }
    c.heading = wrap(c.heading + steer * dt * Math.min(1, 0.4 + c.speed / 3));
    c.speed += Math.max(-2.5 * dt, Math.min(1.4 * dt, target - c.speed));
    c.x += Math.sin(c.heading) * c.speed * dt;
    c.z -= Math.cos(c.heading) * c.speed * dt;
  }

  private readonly wPos = new THREE.Vector3();
  private readonly wFwd = new THREE.Vector3();
  private readonly wRight = new THREE.Vector3();
  private leaveWake(wake: Wake, c: Craft, dt: number, t: number): void {
    this.wPos.set(c.x, 0, c.z);
    this.wFwd.set(Math.sin(c.heading), 0, -Math.cos(c.heading));
    this.wRight.set(Math.cos(c.heading), 0, Math.sin(c.heading));
    const hull = { halfLength: c.k.half + 1.0, halfBeam: c.k.radius * 0.7, sternZ: c.k.half + 1.0 };
    wake.emit(c.emitter, { dt, t, pos: this.wPos, fwd: this.wFwd, right: this.wRight, speed: c.speed, planing: 0, slam: 0, throttle: Math.min(1, c.speed / c.k.cruise) * (c.speed > 0.5 ? 0.6 : 0), sea: P.waveScale }, hull, 0.45);
  }

  private pose(c: Craft, t: number, dt: number): void {
    const L = c.k.half + 1.4;
    const B = c.k.radius * 1.3;
    const fx = Math.sin(c.heading);
    const fz = -Math.cos(c.heading);
    const rx = Math.cos(c.heading);
    const rz = Math.sin(c.heading);
    const hb = waterHeight(c.x + fx * L, c.z + fz * L, t);
    const hs = waterHeight(c.x - fx * L, c.z - fz * L, t);
    const hr = waterHeight(c.x + rx * B, c.z + rz * B, t);
    const hl = waterHeight(c.x - rx * B, c.z - rz * B, t);
    const k = 1 - Math.exp(-dt * 4);
    c.pitch += (Math.atan2(hb - hs, L * 2) + 0.03 * (c.speed / c.k.cruise) - c.pitch) * k;
    c.roll += (Math.atan2(hr - hl, B * 2) - c.roll) * k;
    c.obj.position.set(c.x, (hb + hs + hr + hl) / 4 + c.k.ride, c.z);
    c.obj.rotation.set(c.pitch, -c.heading, c.roll);
  }

  /**
   * Collision with the player's hull. Pushes the player out, bounces the velocity and returns the closing
   * speed (m/s) of the hardest hit this frame, or 0.
   */
  collide(pos: THREE.Vector3, vel: THREE.Vector3, fwd: THREE.Vector3, fit: HullFit): number {
    if (!this.enabled) return 0;
    const rp = fit.margin * 0.65;
    const probes: [number, number][] = [[pos.x, pos.z], [pos.x + fwd.x * fit.ahead * 0.6, pos.z + fwd.z * fit.ahead * 0.6], [pos.x - fwd.x * fit.astern * 0.6, pos.z - fwd.z * fit.astern * 0.6]];
    let hit = 0;
    const d = this.distress;
    if (d && d.obj.visible) {
      for (const [qx, qz] of probes) {
        const dx = qx - d.x;
        const dz = qz - d.z;
        const dist = Math.hypot(dx, dz);
        const min = 1.1 + rp;
        if (dist >= min || dist < 1e-3) continue;
        const nx = dx / dist;
        const nz = dz / dist;
        pos.x += nx * (min - dist) * 0.8;
        pos.z += nz * (min - dist) * 0.8;
        const closing = -(vel.x * nx + vel.z * nz);
        if (closing > 0) {
          vel.x += nx * closing * 1.2;
          vel.z += nz * closing * 1.2;
          vel.multiplyScalar(0.9);
          hit = Math.max(hit, closing);
        }
      }
    }
    for (const c of this.crafts) {
      if (!c.visible) continue;
      const fx = Math.sin(c.heading);
      const fz = -Math.cos(c.heading);
      const tvx = fx * c.speed;
      const tvz = fz * c.speed;
      for (const s of [-1, 1]) {
        const cx = c.x + fx * c.k.half * s;
        const cz = c.z + fz * c.k.half * s;
        for (const [qx, qz] of probes) {
          const dx = qx - cx;
          const dz = qz - cz;
          const d = Math.hypot(dx, dz);
          const min = c.k.radius + rp;
          if (d >= min || d < 1e-3) continue;
          const nx = dx / d;
          const nz = dz / d;
          pos.x += nx * (min - d) * 0.8;
          pos.z += nz * (min - d) * 0.8;
          const closing = -((vel.x - tvx) * nx + (vel.z - tvz) * nz);
          if (closing > 0) {
            vel.x += nx * closing * 1.2;
            vel.z += nz * closing * 1.2;
            vel.multiplyScalar(0.9);
            c.speed = Math.max(0, c.speed - closing * 0.5);
            c.halt = Math.max(c.halt, 4);
            hit = Math.max(hit, closing);
          }
          c.x -= nx * (min - d) * 0.2;
          c.z -= nz * (min - d) * 0.2;
        }
      }
    }
    return hit;
  }
}

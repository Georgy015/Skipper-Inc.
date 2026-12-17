import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FEATURES } from './terrain';

/**
 * Herring gulls. Flocks soar in lazy circles over the ports and islands, flapping in bursts and
 * gliding in between; others stand on rocks and sea stacks, and take off when the boat gets close.
 * Local axes: the bird faces +Z, wings extend along ±X, up is +Y.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const WING_SPAN = 0.78; // one wing, m
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function paint(g: THREE.BufferGeometry, r: number, gr: number, b: number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = gr; c[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function bodyGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, col: [number, number, number], m: THREE.Matrix4): void => {
    const gg = g.toNonIndexed();
    gg.deleteAttribute('uv');
    gg.applyMatrix4(m);
    paint(gg, ...col);
    parts.push(gg);
  };
  const M = new THREE.Matrix4();
  const white: [number, number, number] = [0.84, 0.82, 0.76];
  // torso, tapering to the tail
  add(new THREE.SphereGeometry(1, 18, 12), white, M.compose(new THREE.Vector3(0, 0.2, 0), new THREE.Quaternion(), new THREE.Vector3(0.105, 0.1, 0.3)));
  add(new THREE.SphereGeometry(1, 12, 8), white, M.clone().compose(new THREE.Vector3(0, 0.2, -0.2), new THREE.Quaternion(), new THREE.Vector3(0.07, 0.065, 0.2)));
  // grey mantle over the back
  add(new THREE.SphereGeometry(1, 14, 8), [0.45, 0.46, 0.47], M.clone().compose(new THREE.Vector3(0, 0.245, -0.04), new THREE.Quaternion(), new THREE.Vector3(0.1, 0.06, 0.2)));
  // head and neck
  add(new THREE.SphereGeometry(1, 12, 10), white, M.clone().compose(new THREE.Vector3(0, 0.29, 0.25), new THREE.Quaternion(), new THREE.Vector3(0.052, 0.055, 0.07)));
  add(new THREE.SphereGeometry(1, 10, 8), white, M.clone().compose(new THREE.Vector3(0, 0.255, 0.2), new THREE.Quaternion(), new THREE.Vector3(0.05, 0.06, 0.08)));
  // beak: yellow, hooked down at the tip
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.08, 0, 0));
  add(new THREE.ConeGeometry(0.019, 0.1, 8), [0.95, 0.72, 0.12], M.clone().compose(new THREE.Vector3(0, 0.282, 0.35), q, new THREE.Vector3(1, 1, 0.75)));
  // red spot on the lower beak
  add(new THREE.SphereGeometry(0.008, 6, 4), [0.8, 0.1, 0.06], M.clone().compose(new THREE.Vector3(0, 0.268, 0.345), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
  // dark eye
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(0.01, 6, 4), [0.05, 0.04, 0.03], M.clone().compose(new THREE.Vector3(sx * 0.037, 0.3, 0.27), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)));
  // tail fan
  add(new THREE.BoxGeometry(0.12, 0.012, 0.16), white, M.clone().compose(new THREE.Vector3(0, 0.205, -0.42), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0, 0)), new THREE.Vector3(1, 1, 1)));
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  return g;
}

function legsGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.CylinderGeometry(0.007, 0.007, 0.2, 5).toNonIndexed();
    leg.deleteAttribute('uv');
    leg.translate(sx * 0.04, 0.1, 0.02);
    paint(leg, 0.85, 0.5, 0.45);
    parts.push(leg);
    const foot = new THREE.BoxGeometry(0.05, 0.006, 0.08).toNonIndexed();
    foot.deleteAttribute('uv');
    foot.translate(sx * 0.04, 0.003, 0.05);
    paint(foot, 0.85, 0.5, 0.45);
    parts.push(foot);
  }
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  return g;
}

/** A wing segment between span fractions t0..t1: a swept, tapered, slightly cambered blade. */
function wingGeometry(t0: number, t1: number): THREE.BufferGeometry {
  const NS = 5;
  const NC = 3;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const chordAt = (t: number): number => 0.25 * (1 - t) ** 0.8 + 0.06 * t + 0.05 * Math.sin(Math.min(1, t * 1.6) * Math.PI) * (1 - t);
  const sweepAt = (t: number): number => -0.04 - 0.3 * t * t; // leading edge sweeps back towards the tip
  for (let i = 0; i <= NS; i++) {
    const t = t0 + ((t1 - t0) * i) / NS;
    const x = t * WING_SPAN;
    const ch = chordAt(t);
    for (let j = 0; j <= NC; j++) {
      const u = j / NC; // 0 leading edge, 1 trailing edge
      const z = sweepAt(t) + 0.06 * (1 - t) - u * ch;
      const y = 0.035 * Math.sin(u * Math.PI) * (1 - t) - 0.012 * t;
      pos.push(x, 0.2 + 0.07 + y, z);
      // grey mantle colour to a white-edged black wing tip
      const tip = smooth(0.62, 0.86, t);
      const trailing = smooth(0.7, 1.0, u) * (1 - tip * 0.5);
      let r = 0.46 + 0.38 * trailing;
      let g = 0.47 + 0.36 * trailing;
      let b = 0.48 + 0.3 * trailing;
      r = r * (1 - tip) + 0.05 * tip;
      g = g * (1 - tip) + 0.05 * tip;
      b = b * (1 - tip) + 0.06 * tip;
      // little white "mirror" in the black tip
      const mirror = smooth(0.8, 0.88, t) * (1 - smooth(0.9, 0.95, t)) * (1 - smooth(0.2, 0.5, u));
      r += mirror * 0.7; g += mirror * 0.7; b += mirror * 0.7;
      col.push(r, g, b);
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NC; j++) {
      const a = i * (NC + 1) + j;
      const b = a + 1;
      const c = a + NC + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

interface Shared {
  body: THREE.BufferGeometry;
  legs: THREE.BufferGeometry;
  inner: THREE.BufferGeometry;
  outer: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
  wingMat: THREE.MeshStandardMaterial;
}

type Mode = 'perched' | 'soar' | 'landing';

interface Gull {
  root: THREE.Group;
  legs: THREE.Mesh;
  pivots: THREE.Object3D[]; // [left, right]
  outers: THREE.Object3D[];
  mode: Mode;
  // soaring
  cx: number; cz: number; rad: number; alt: number; ang: number; dir: number; speed: number; phase: number; ecc: number;
  // perched
  px: number; pz: number; py: number; yaw: number;
  home: boolean; // true once it has been scared away from a rock and should return
  timer: number;
  scale: number;
  vy: number;
}

export interface Birds {
  group: THREE.Group;
  update(dt: number, t: number, boatX: number, boatZ: number, boatSpeed: number): void;
  readonly stats: { flying: number; perched: number };
}

function makeGull(sh: Shared, scale: number): Gull {
  const root = new THREE.Group();
  const body = new THREE.Mesh(sh.body, sh.mat);
  root.add(body);
  const legs = new THREE.Mesh(sh.legs, sh.mat);
  root.add(legs);
  const pivots: THREE.Object3D[] = [];
  const outers: THREE.Object3D[] = [];
  for (const side of [1, -1]) {
    const pivot = new THREE.Object3D();
    pivot.position.set(side * 0.07, 0, 0);
    const mirror = new THREE.Group();
    mirror.scale.x = side;
    const inner = new THREE.Mesh(sh.inner, sh.wingMat);
    const outerPivot = new THREE.Object3D();
    outerPivot.position.set(0.4 * WING_SPAN, 0.27, -0.04 - 0.3 * 0.16 + 0.06 * 0.6);
    const outer = new THREE.Mesh(sh.outer, sh.wingMat);
    outer.position.set(-0.4 * WING_SPAN, -0.27, -(-0.04 - 0.3 * 0.16 + 0.06 * 0.6));
    outerPivot.add(outer);
    mirror.add(inner, outerPivot);
    pivot.add(mirror);
    root.add(pivot);
    pivots.push(pivot);
    outers.push(outerPivot);
  }
  root.scale.setScalar(scale);
  root.frustumCulled = true;
  return {
    root, legs, pivots, outers, mode: 'soar', cx: 0, cz: 0, rad: 50, alt: 20, ang: 0, dir: 1, speed: 8, phase: 0, ecc: 1,
    px: 0, pz: 0, py: 0, yaw: 0, home: false, timer: 0, scale, vy: 0,
  };
}

export function buildBirds(docks: { x: number; z: number }[], perches: { x: number; y: number; z: number }[]): Birds {
  const sh: Shared = {
    body: bodyGeometry(),
    legs: legsGeometry(),
    inner: wingGeometry(0, 0.4),
    outer: wingGeometry(0.4, 1),
    mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }),
    wingMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }),
  };
  const group = new THREE.Group();
  group.name = 'gulls';
  const gulls: Gull[] = [];
  const R = rng(9137);
  const SCALE = 1.35; // a touch oversized so they read from the boat

  // --- flocks circling over ports, islands and open water ----------------------------------------
  const anchors: { x: number; z: number; r: number; n: number }[] = [];
  for (const d of docks) anchors.push({ x: d.x, z: d.z, r: 55, n: 3 });
  for (const f of FEATURES) if (f.kind === 'island') anchors.push({ x: f.x, z: f.z, r: f.r + 40, n: 3 });
  anchors.push({ x: 300, z: 120, r: 120, n: 2 }, { x: -600, z: -250, r: 120, n: 2 }, { x: 500, z: -700, r: 120, n: 2 });
  for (const a of anchors) {
    const dir = R() < 0.5 ? 1 : -1;
    for (let i = 0; i < a.n; i++) {
      const g = makeGull(sh, SCALE * (0.9 + R() * 0.2));
      g.mode = 'soar';
      g.cx = a.x + (R() - 0.5) * 20;
      g.cz = a.z + (R() - 0.5) * 20;
      g.rad = a.r * (0.7 + R() * 0.7);
      g.alt = 14 + R() * 26;
      g.ang = R() * Math.PI * 2;
      g.dir = dir;
      g.speed = 7 + R() * 3;
      g.phase = R() * 100;
      g.ecc = 0.75 + R() * 0.4;
      gulls.push(g);
      group.add(g.root);
    }
  }

  // --- gulls standing on rocks ------------------------------------------------------------------
  const nearDock = (x: number, z: number): boolean => docks.some((d) => Math.hypot(d.x - x, d.z - z) < 28);
  const spots: { x: number; z: number; h: number }[] = [];
  const pool = perches.filter((p) => !nearDock(p.x, p.z));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  for (const p of pool.slice(0, 34)) spots.push({ x: p.x, z: p.z, h: p.y });
  for (const s of spots) {
    const n = 1 + Math.floor(R() * 2.2);
    const base = R() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const g = makeGull(sh, SCALE * (0.92 + R() * 0.16));
      g.mode = 'perched';
      g.px = s.x + (i ? Math.cos(base + i * 2.1) * 0.5 : 0);
      g.pz = s.z + (i ? Math.sin(base + i * 2.1) * 0.5 : 0);
      g.py = s.h;
      g.yaw = base + (R() - 0.5) * 2;
      g.phase = R() * 100;
      g.timer = 0;
      gulls.push(g);
      group.add(g.root);
    }
  }

  const stats = { flying: 0, perched: 0 };
  const CULL = 650;

  function pose(g: Gull, flapAmp: number, flapPhase: number, perchedFold: number): void {
    for (let s = 0; s < 2; s++) {
      const sign = s === 0 ? 1 : -1;
      const flap = Math.sin(flapPhase) * 0.55 * flapAmp;
      const lag = Math.sin(flapPhase - 0.9) * 0.45 * flapAmp;
      g.pivots[s].scale.set(1 - perchedFold * 0.5, 1, 1);
      g.pivots[s].rotation.set(0, sign * perchedFold * 1.45, sign * (0.12 * (1 - perchedFold) + flap + perchedFold * 0.2), 'YZX');
      g.outers[s].rotation.set(0, 0, sign * (lag - 0.1 * (1 - perchedFold) + perchedFold * 0.1));
    }
  }

  function update(dt: number, t: number, bx: number, bz: number, bspeed: number): void {
    let fl = 0;
    let pe = 0;
    for (const g of gulls) {
      const ref = g.mode === 'perched' ? g.px : g.cx;
      const refz = g.mode === 'perched' ? g.pz : g.cz;
      const far = Math.hypot(ref - bx, refz - bz) > CULL + g.rad;
      if (far && g.mode !== 'landing') { g.root.visible = false; continue; }
      g.root.visible = true;

      if (g.mode === 'perched') {
        pe++;
        const dB = Math.hypot(g.px - bx, g.pz - bz);
        if (dB < 22 + bspeed * 1.5) {
          // spooked: leap off and circle away from the boat
          g.mode = 'soar';
          g.cx = g.px + (g.px - bx) * 0.8;
          g.cz = g.pz + (g.pz - bz) * 0.8;
          g.rad = 45 + R() * 30;
          g.ang = Math.atan2(g.pz - g.cz, g.px - g.cx);
          g.alt = g.py + 2;
          g.vy = 4;
          g.speed = 8;
          g.dir = R() < 0.5 ? 1 : -1;
          g.home = true;
          g.timer = 25 + R() * 20;
          continue;
        }
        g.root.position.set(g.px, g.py, g.pz);
        // an idle glance every now and then
        const look = Math.sin(t * 0.37 + g.phase) * Math.sin(t * 0.91 + g.phase * 1.7);
        g.root.rotation.set(-0.42, g.yaw + look * 0.5, 0, 'YXZ');
        g.legs.visible = true;
        pose(g, 0, 0, 1);
        continue;
      }

      g.legs.visible = false;
      if (g.mode === 'soar') {
        fl++;
        const w = (g.speed / g.rad) * g.dir;
        const a0 = g.ang;
        g.ang += w * dt;
        const x0 = g.cx + Math.cos(a0) * g.rad * g.ecc;
        const z0 = g.cz + Math.sin(a0) * g.rad;
        const x1 = g.cx + Math.cos(g.ang) * g.rad * g.ecc;
        const z1 = g.cz + Math.sin(g.ang) * g.rad;
        // climb to cruising height after take-off, otherwise bob gently on the thermals
        const bob = g.alt + Math.sin(t * 0.23 + g.phase) * 3.5;
        const cur = g.root.position.y;
        const y = g.vy > 0 ? Math.min(cur + g.vy * dt, Math.max(bob, g.alt + 6)) : bob;
        if (g.vy > 0 && y >= bob - 0.2) g.vy = 0;
        g.root.position.set(x1, g.vy > 0 ? y : y, z1);
        const dx = x1 - x0;
        const dz = z1 - z0;
        const yaw = Math.atan2(dx, dz);
        const bank = THREE.MathUtils.clamp(-w * 2.2, -0.5, 0.5);
        g.root.rotation.set(-0.05 + (g.vy > 0 ? -0.35 : 0), yaw, bank, 'YXZ');
        // bursts of wingbeats separated by long glides
        const burst = smooth(0.1, 0.5, Math.sin(t * 0.33 + g.phase) + (g.vy > 0 ? 2 : 0));
        pose(g, 0.25 + burst * 0.9, t * (7 + burst * 2.5) + g.phase, 0);
        if (g.home) {
          g.timer -= dt;
          if (g.timer < 0 && Math.hypot(g.px - bx, g.pz - bz) > 70) g.mode = 'landing';
        }
      } else {
        // glide back down to the rock
        fl++;
        const p = g.root.position;
        const dx = g.px - p.x;
        const dz = g.pz - p.z;
        const dy = g.py + 0.05 - p.y;
        const d = Math.hypot(dx, dz);
        const sp = Math.max(2.2, Math.min(7, d * 0.6));
        const step = Math.min(d, sp * dt);
        if (d > 0.05) { p.x += (dx / d) * step; p.z += (dz / d) * step; }
        const rate = Math.min(Math.abs(dy), Math.max(1.2, d > 0.1 ? Math.abs(dy) * (step / d) / dt : 3) * dt);
        p.y += Math.sign(dy) * rate;
        // keep well above the ground until close, then settle
        if (d > 6) p.y = Math.max(p.y, g.py + Math.min(8, d * 0.5));
        g.root.rotation.set(-0.1, Math.atan2(dx, dz), 0, 'YXZ');
        const close = smooth(8, 1, d);
        pose(g, 1 - close * 0.4, t * 9 + g.phase, 0);
        if (d < 0.15 && Math.abs(dy) < 0.12) {
          g.mode = 'perched';
          g.home = false;
        }
      }
    }
    stats.flying = fl;
    stats.perched = pe;
  }

  // start gulls at their cruising height
  for (const g of gulls) if (g.mode === 'soar') g.root.position.y = g.alt;

  return { group, update, stats };
}

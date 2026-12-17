import * as THREE from 'three';
import { FEATURES, groundHeight, slopeAt, type Island } from './terrain';
import { withHaze } from './landMaterial';
import { corrugatedBump, corrugatedTexture, detailBump, pileTexture, plasterTexture, woodPlankTexture } from './textures';
import type { Place } from './missions';
import type { Exclusion } from './vegetation';

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const hashStr = (str: string): number => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
};

export interface PierSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
}

export interface PortBuild {
  group: THREE.Group;
  exclusions: Exclusion[];
  piers: PierSegment[];
}

let shared: ReturnType<typeof makeShared> | undefined;
function makeShared() {
  const plank = woodPlankTexture();
  const pile = pileTexture();
  const plaster = plasterTexture();
  const tin = corrugatedTexture();
  const tinBump = corrugatedBump();
  const wood = (color: number, map?: THREE.Texture) => withHaze(new THREE.MeshStandardMaterial({ color, ...(map ? { map } : {}), roughness: 0.88, bumpMap: detailBump(), bumpScale: 0.6 }));
  return {
    plank: withHaze(new THREE.MeshStandardMaterial({ map: plank, roughness: 0.9, bumpMap: plank, bumpScale: 0.8 })),
    pile: withHaze(new THREE.MeshStandardMaterial({ map: pile, roughness: 0.95 })),
    beam: wood(0x7a6248),
    steel: withHaze(new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.55, metalness: 0.7 })),
    rubber: withHaze(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.95 })),
    stone: withHaze(new THREE.MeshStandardMaterial({ color: 0x8a847a, roughness: 0.98, bumpMap: detailBump(), bumpScale: 2 })),
    plaster: (c: number) => withHaze(new THREE.MeshStandardMaterial({ color: c, map: plaster, roughness: 0.93, bumpMap: plaster, bumpScale: 0.4 })),
    roof: (c: number) => withHaze(new THREE.MeshStandardMaterial({ color: c, map: tin, bumpMap: tinBump, bumpScale: 1.4, roughness: 0.72, metalness: 0.12, side: THREE.DoubleSide })),
    glass: new THREE.MeshStandardMaterial({ color: 0x14212b, roughness: 0.06, metalness: 0.2 }),
    frame: withHaze(new THREE.MeshStandardMaterial({ color: 0xece8dc, roughness: 0.7 })),
    door: wood(0x4b3626),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 1.4) }),
    wood,
  };
}

const box = (w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
};

// ---- a village house --------------------------------------------------------------------------------

const WALLS = [0xe9e3d3, 0xd9c585, 0x86a8ba, 0xc9d3c0, 0xe0b9a0, 0xefeadc, 0x9fb7a0];
const ROOFS = [0x8f3d2c, 0x6c7378, 0x3d6a4f, 0x8f3d2c, 0x7a5f4a];

function makeHouse(w: number, d: number, hgt: number, R: () => number): THREE.Group {
  const S = shared!;
  const g = new THREE.Group();
  const wallC = WALLS[Math.floor(R() * WALLS.length)];
  const wallMat = S.plaster(wallC);
  const base = 0.4;
  g.add(box(w + 0.25, 1.6, d + 0.25, S.stone, 0, -0.5, 0)); // stone plinth buried in the slope
  g.add(box(w, hgt, d, wallMat, 0, base + hgt / 2, 0));
  // gable roof with overhang
  const theta = (22 + R() * 10) * (Math.PI / 180);
  const hd = d / 2 + 0.4;
  const slope = hd / Math.cos(theta);
  const roofMat = S.roof(ROOFS[Math.floor(R() * ROOFS.length)]);
  const top = base + hgt;
  for (const s of [-1, 1]) {
    const r = box(w + 0.7, 0.07, slope, roofMat, 0, top + (hd * Math.tan(theta)) / 2 + 0.02, (s * hd) / 2);
    r.rotation.x = s * theta;
    g.add(r);
  }
  g.add(box(w + 0.74, 0.1, 0.16, S.roof(0x59595a), 0, top + hd * Math.tan(theta) + 0.05, 0)); // ridge cap
  // gable ends
  const gh = (d / 2) * Math.tan(theta);
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, gh)]);
  for (const s of [-1, 1]) {
    const tri = new THREE.Mesh(new THREE.ShapeGeometry(shape), wallMat);
    tri.position.set((s * w) / 2, top, 0);
    tri.rotation.y = s * (Math.PI / 2);
    g.add(tri);
  }
  // door on the front (+z) face
  const dx = (R() - 0.5) * (w - 2.6);
  g.add(box(0.95, 2.05, 0.09, S.door, dx, base + 1.025, d / 2 + 0.03));
  g.add(box(1.15, 0.12, 0.35, S.frame, dx, base + 2.12, d / 2 + 0.1)); // lintel
  g.add(box(1.3, 0.2, 0.5, S.stone, dx, base + 0.05, d / 2 + 0.22)); // step
  // windows with frames, sills and shutters
  const shutterC = [0x2d6a8f, 0x3e7d4a, 0xa13b2e, 0x2f4a6b][Math.floor(R() * 4)];
  const shutterMat = S.wood(shutterC);
  const winXs: number[] = [];
  const n = Math.max(1, Math.floor((w - 1.5) / 2.2));
  for (let i = 0; i < n; i++) winXs.push(-w / 2 + (w * (i + 0.5)) / n);
  for (const sz of [1, -1]) {
    for (const wx of winXs) {
      if (sz === 1 && Math.abs(wx - dx) < 1.3) continue;
      const y = base + hgt * 0.55;
      g.add(box(0.98, 1.18, 0.06, S.frame, wx, y, sz * (d / 2 + 0.02)));
      g.add(box(0.82, 1.02, 0.08, S.glass, wx, y, sz * (d / 2 + 0.035)));
      g.add(box(1.1, 0.07, 0.2, S.frame, wx, y - 0.62, sz * (d / 2 + 0.1)));
      for (const sx of [-1, 1]) g.add(box(0.42, 1.14, 0.05, shutterMat, wx + sx * 0.7, y, sz * (d / 2 + 0.06)));
    }
  }
  if (R() < 0.5) g.add(box(0.5, 1.6, 0.5, S.stone, w * 0.25, top + 0.9, -d * 0.15)); // chimney
  if (R() < 0.45) {
    // small veranda on the front
    const vw = Math.min(w - 0.4, 3.4);
    g.add(box(vw, 0.14, 1.5, S.plank, dx * 0.2, base - 0.05, d / 2 + 0.8));
    const vr = box(vw + 0.3, 0.06, 1.7, S.roof(0x59595a), dx * 0.2, base + 2.45, d / 2 + 0.85);
    vr.rotation.x = 0.1;
    g.add(vr);
    for (const sx of [-1, 1]) g.add(box(0.1, 2.4, 0.1, S.beam, dx * 0.2 + (sx * vw) / 2, base + 1.2, d / 2 + 1.5));
  }
  return g;
}

// ---- the pier ---------------------------------------------------------------------------------------

function makePier(length: number, R: () => number): THREE.Group {
  const S = shared!;
  const g = new THREE.Group();
  const DECK = 1.5;
  const W = 3.2;
  // deck planks
  const spacing = 0.172;
  const count = Math.floor(length / spacing);
  const plankGeo = new THREE.BoxGeometry(1, 0.06, 0.15); // long axis X, scaled per instance
  const planks = new THREE.InstancedMesh(plankGeo, S.plank, count);
  planks.castShadow = true;
  planks.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const pv = new THREE.Vector3();
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const s = (i + 0.5) * spacing;
    const wide = s > length - 5 ? 1.75 : 1;
    e.set(0, Math.PI / 2 + (R() - 0.5) * 0.02, 0);
    q.setFromEuler(e);
    m.compose(pv.set(s, DECK + (R() - 0.5) * 0.008, 0), q, sc.set(W * wide, 1, 1));
    planks.setMatrixAt(i, m);
    const v = 0.72 + R() * 0.36;
    tint.setRGB(v, v * (0.96 + R() * 0.06), v * (0.9 + R() * 0.08));
    planks.setColorAt(i, tint);
  }
  g.add(planks);
  // stringers and cross beams under the deck
  for (const z of [-1.35, 0, 1.35]) g.add(box(length, 0.24, 0.15, S.beam, length / 2, DECK - 0.17, z));
  const wideStart = length - 5;
  g.add(box(5, 0.24, 0.15, S.beam, length - 2.5, DECK - 0.17, -2.4), box(5, 0.24, 0.15, S.beam, length - 2.5, DECK - 0.17, 2.4));
  for (let s = 0.6; s < length; s += 3.4) g.add(box(0.16, 0.22, s > wideStart ? 5.6 : 3.5, S.beam, s, DECK - 0.42, 0));
  // piles: tall round timbers with a weed-and-barnacle band at the waterline
  const pileGeo = new THREE.CylinderGeometry(0.17, 0.2, 5.2, 10);
  const pileSpots: [number, number][] = [];
  for (let s = 0.6; s < length; s += 3.4) pileSpots.push([s, -1.48], [s, 1.48]);
  pileSpots.push([length - 0.4, -2.55], [length - 0.4, 2.55], [length - 4.4, -2.55], [length - 4.4, 2.55]);
  const piles = new THREE.InstancedMesh(pileGeo, S.pile, pileSpots.length);
  piles.castShadow = true;
  piles.receiveShadow = true;
  pileSpots.forEach(([x, z], i) => {
    e.set((R() - 0.5) * 0.03, R() * 6, (R() - 0.5) * 0.03);
    q.setFromEuler(e);
    m.compose(pv.set(x, -1.15 + (R() - 0.5) * 0.15, z), q, sc.set(1, 1, 1));
    piles.setMatrixAt(i, m);
  });
  g.add(piles);
  // bollards, tyre fenders and a lamp post at the seaward end
  for (const z of [-2.35, 2.35]) {
    for (const x of [length - 3.0, length - 0.5]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.34, 10), S.steel);
      b.position.set(x, DECK + 0.2, z);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.1, 0.1, 10), S.steel);
      cap.position.set(x, DECK + 0.42, z);
      g.add(b, cap);
    }
  }
  for (let i = 0; i < 4; i++) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.1, 8, 16), S.rubber);
    t.position.set(length - 0.4 - i * 1.3, DECK - 0.5, i % 2 ? 2.7 : -2.7);
    t.rotation.set(0, Math.PI / 2, 0);
    t.castShadow = true;
    g.add(t);
  }
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.4, 8), S.steel);
  post.position.set(length - 0.5, DECK + 1.3, -2.6);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), S.lamp);
  lamp.position.set(length - 0.5, DECK + 2.6, -2.6);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.2, 12), S.steel);
  hood.position.set(length - 0.5, DECK + 2.82, -2.6);
  g.add(post, lamp, hood);
  // barrels, crates and a coil of rope near the shore end
  const barrelMat = [0x2f6b8f, 0x8f3a2c, 0x3a6b4c].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: 0.5 }));
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.85, 16), barrelMat[i % 3]);
    b.position.set(2.0 + (i % 2) * 0.62, DECK + 0.47, -1.2 + Math.floor(i / 2) * 0.62);
    b.castShadow = true;
    g.add(b);
    for (const ry of [-0.25, 0.25]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.018, 6, 18), S.steel);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(b.position.x, DECK + 0.47 + ry, b.position.z);
      g.add(ring);
    }
  }
  const crateMat = S.wood(0x8a6a45);
  for (let i = 0; i < 5; i++) {
    const c = box(0.62, 0.42, 0.46, crateMat, 3.6 + (i % 3) * 0.7, DECK + 0.24 + (i > 2 ? 0.42 : 0), 1.0 + (R() - 0.5) * 0.1);
    c.rotation.y = (R() - 0.5) * 0.25;
    g.add(c);
  }
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 22), new THREE.MeshStandardMaterial({ color: 0xcdbf9a, roughness: 1 }));
  coil.rotation.x = Math.PI / 2;
  coil.position.set(5.2, DECK + 0.09, -1.1);
  g.add(coil);
  return g;
}

// ---- lighthouse -------------------------------------------------------------------------------------

function makeLighthouse(): THREE.Group {
  const S = shared!;
  const g = new THREE.Group();
  const white = S.plaster(0xf1ede2);
  const red = S.plaster(0xb2342b);
  const H = 15;
  const radius = (y: number) => 2.0 - 0.85 * Math.pow(y / H, 0.9);
  const bands = [0, 3.8, 7.6, 11.4, H];
  for (let i = 0; i < 4; i++) {
    const pts: THREE.Vector2[] = [];
    for (let k = 0; k <= 6; k++) {
      const y = bands[i] + ((bands[i + 1] - bands[i]) * k) / 6;
      pts.push(new THREE.Vector2(radius(y), y));
    }
    const lathe = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), i % 2 ? red : white);
    lathe.castShadow = true;
    lathe.receiveShadow = true;
    g.add(lathe);
  }
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.8, 2.2, 20), S.stone)); // stone plinth
  g.children[g.children.length - 1].position.y = -0.2;
  // slit windows spiralling up and a door
  for (let i = 0; i < 6; i++) {
    const y = 2.4 + i * 2.1;
    const a = i * 1.9;
    const win = box(0.28, 0.7, 0.12, S.glass, Math.cos(a) * (radius(y) - 0.02), y, Math.sin(a) * (radius(y) - 0.02));
    win.rotation.y = -a + Math.PI / 2;
    g.add(win);
  }
  g.add(box(0.9, 1.9, 0.16, S.door, 0, 1.0, radius(1) + 0.05));
  // gallery with railings
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 1.7, 0.35, 24), S.steel);
  gallery.position.y = H + 0.1;
  g.add(gallery);
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 5), S.steel, 28);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    m.makeTranslation(Math.cos(a) * 1.95, H + 0.75, Math.sin(a) * 1.95);
    posts.setMatrixAt(i, m);
  }
  g.add(posts);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.04, 6, 36), S.steel);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = H + 1.25;
  g.add(rail);
  // lantern room: glass, a bright lamp, a copper dome
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 1.0, 1.9, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xbfe4f0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, side: THREE.DoubleSide }),
  );
  glass.position.y = H + 1.3;
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.6, 1.8) }));
  core.position.y = H + 1.3;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3f7863, roughness: 0.45, metalness: 0.6 }));
  dome.position.y = H + 2.2;
  const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 0.9, 6), S.steel);
  spike.position.y = H + 3.5;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g.add(box(0.07, 1.9, 0.07, S.steel, Math.cos(a) * 1.0, H + 1.3, Math.sin(a) * 1.0));
  }
  g.add(glass, core, dome, spike);
  g.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.isMesh) {
      mm.castShadow = true;
    }
  });
  return g;
}

// ---- ports ------------------------------------------------------------------------------------------

export interface PortSpec {
  placeId: string;
  islandId: string;
  houses: number;
  lighthouse?: boolean;
  pier?: boolean;
}
export const PORTS: PortSpec[] = [
  { placeId: 'georgetown', islandId: 'georgetown', houses: 7, lighthouse: true, pier: true },
  { placeId: 'palm', islandId: 'palm', houses: 6, pier: true },
  { placeId: 'cutlass', islandId: 'cutlass', houses: 6, pier: true },
  { placeId: 'sunset', islandId: 'sunset', houses: 5, pier: true },
  { placeId: 'pelican', islandId: 'pelican', houses: 1, pier: true },
];

export function buildPorts(places: Record<string, Place>): PortBuild {
  shared = shared ?? makeShared();
  const group = new THREE.Group();
  const exclusions: Exclusion[] = [];
  const piers: PierSegment[] = [];

  for (const spec of PORTS) {
    const place = places[spec.placeId];
    const isl = FEATURES.find((f): f is Island => f.kind === 'island' && f.id === spec.islandId);
    if (!place || !isl) continue;
    const R = rng(hashStr(spec.placeId));

    // pier: from the shore out to just short of the mooring ring
    const ux = isl.x - place.dock.x;
    const uz = isl.z - place.dock.z;
    const ul = Math.hypot(ux, uz);
    const ix = ux / ul;
    const iz = uz / ul;
    let t = 0;
    while (t < ul && groundHeight(place.dock.x + ix * t, place.dock.z + iz * t) < 0.9) t += 0.5;
    const root = new THREE.Vector3(place.dock.x + ix * t, 0, place.dock.z + iz * t);
    const length = t - 8;
    if (spec.pier && length > 9) {
      const pier = makePier(length, R);
      pier.position.set(root.x, 0, root.z);
      pier.rotation.y = -Math.atan2(-iz, -ix);
      group.add(pier);
      piers.push({ ax: root.x, az: root.z, bx: root.x - ix * length, bz: root.z - iz * length, half: 2.0 });
      exclusions.push({ x: root.x, z: root.z, r: 9 });
    }

    // houses inland of the pier root
    const placed: { x: number; z: number }[] = [];
    let attempts = 0;
    const baseAngle = Math.atan2(iz, ix);
    while (placed.length < spec.houses && attempts++ < 400) {
      const a = baseAngle + (R() - 0.5) * 2.6;
      const rr = 11 + R() * 34;
      const x = root.x + Math.cos(a) * rr;
      const z = root.z + Math.sin(a) * rr;
      const h = groundHeight(x, z);
      if (h < 1.7 || h > 6) continue;
      const g = slopeAt(x, z);
      if (Math.hypot(g.gx, g.gz) > 0.35) continue;
      if (placed.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 11 * 11)) continue;
      const w = spec.houses === 1 ? 4.4 : 4.6 + R() * 2.6;
      const d = spec.houses === 1 ? 3.6 : 3.4 + R() * 1.8;
      const house = makeHouse(w, d, 2.5 + R() * 0.7, R);
      // base at the highest of the corners so the plinth buries into the slope on the low side
      let top = h;
      for (const [cx, cz] of [[w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]]) top = Math.max(top, groundHeight(x + cx, z + cz));
      house.position.set(x, top - 0.2, z);
      house.rotation.y = -baseAngle + Math.PI / 2 + (R() - 0.5) * 0.7 + (R() < 0.5 ? 0 : Math.PI);
      group.add(house);
      placed.push({ x, z });
      exclusions.push({ x, z, r: Math.max(w, d) * 0.8 + 1.5 });
    }

    // lighthouse on the highest ground of the island
    if (spec.lighthouse) {
      let best = { x: isl.x, z: isl.z, h: -9 };
      for (let z = isl.z - isl.r * 0.8; z <= isl.z + isl.r * 0.8; z += 3) {
        for (let x = isl.x - isl.r * 0.8; x <= isl.x + isl.r * 0.8; x += 3) {
          const h = groundHeight(x, z);
          const g = slopeAt(x, z);
          if (h > best.h && Math.hypot(g.gx, g.gz) < 0.5 && placed.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > 100)) best = { x, z, h };
        }
      }
      const lh = makeLighthouse();
      lh.position.set(best.x, best.h - 0.4, best.z);
      group.add(lh);
      exclusions.push({ x: best.x, z: best.z, r: 7 });
    }
  }

  return { group, exclusions, piers };
}

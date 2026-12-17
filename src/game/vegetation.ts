import * as THREE from 'three';
import { FEATURES, fbm, groundHeight, slopeAt, vnoise, type Island, type Stack } from './terrain';
import { withHaze } from './landMaterial';
import { barkTexture, detailBump, detailMap, frondTexture, grassTexture, leafTexture } from './textures';

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface Exclusion {
  x: number;
  z: number;
  r: number;
}

// ---- geometries -----------------------------------------------------------------------------------

/** A leaning, tapering palm trunk with growth rings. Origin at the foot, +Y up. Returns the crown point. */
function trunkGeometry(height: number, lean: number, seed: number): { geo: THREE.BufferGeometry; top: THREE.Vector3; tilt: number } {
  const R = rng(seed);
  const rings = 16;
  const sides = 9;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const sway = (R() - 0.5) * 0.5;
  const centre = (t: number): [number, number] => [lean * Math.pow(t, 1.7) * height * 0.32 + sway * Math.sin(t * Math.PI) * 0.4, t * height];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const [cx, cy] = centre(t);
    const r = 0.2 * (1 - 0.42 * t) + 0.17 * Math.pow(1 - t, 8) + 0.012 * Math.sin(t * 70);
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      pos.push(cx + Math.cos(a) * r, cy, Math.sin(a) * r);
      uv.push(s / sides, (cy / 1.2));
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let s = 0; s < sides; s++) {
      const a = i * (sides + 1) + s;
      const b = a + sides + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const [tx, ty] = centre(1);
  const [px, py] = centre(0.92);
  return { geo, top: new THREE.Vector3(tx, ty, 0), tilt: Math.atan2(tx - px, ty - py) };
}

/** One drooping palm frond along +Z: a folded strip with a midrib, tip drooping under its weight. */
function frondGeometry(L = 3.6, segs = 12): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = 0.7 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.07 + 0.93 * t)), 0.6) * (0.3 + 0.7 * Math.min(1, t * 3));
    const z = t * L;
    const y = -0.5 * L * 0.5 * t * t - 0.12 * Math.sin(t * 3);
    pos.push(-w, y - 0.28 * w, z, 0, y + 0.03, z, w, y - 0.28 * w, z); // leaflets hang below the rib
    uv.push(0, t, 0.5, t, 1, t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 3;
    const b = a + 3;
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A loose cluster of leaf cards; normals point out from the middle so it shades like a soft mass. */
function bushGeometry(cards: number, seed: number): THREE.BufferGeometry {
  const R = rng(seed);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const centre = new THREE.Vector3(0, 0.35, 0);
  for (let c = 0; c < cards; c++) {
    const p = new THREE.Vector3((R() - 0.5) * 1.3, 0.12 + R() * 0.8, (R() - 0.5) * 1.3);
    const face = new THREE.Vector3(R() - 0.5, 0.3 + R() * 0.7, R() - 0.5).normalize();
    const right = new THREE.Vector3().crossVectors(face, new THREE.Vector3(0, 1, 0.001)).normalize();
    const up = new THREE.Vector3().crossVectors(right, face).normalize();
    const s = 0.42 + R() * 0.3;
    const n = p.clone().sub(centre).normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
    const base = pos.length / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const q = p.clone().addScaledVector(right, u * s).addScaledVector(up, v * s);
      pos.push(q.x, Math.max(0.02, q.y), q.z);
      nor.push(n.x, n.y, n.z);
      uv.push((u + 1) / 2, (v + 1) / 2);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

function grassGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const dx = Math.cos(a) * 0.4;
    const dz = Math.sin(a) * 0.4;
    const base = pos.length / 3;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, 0.65, dz, -dx, 0.65, -dz);
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** An angular boulder: noisy sphere cut by a handful of planes, like fractured rock. */
function boulderGeometry(seed: number): THREE.BufferGeometry {
  const R = rng(seed);
  const geo = new THREE.IcosahedronGeometry(1, 4);
  const pos = geo.getAttribute('position');
  const cuts: THREE.Vector3[] = [];
  for (let i = 0; i < 7; i++) cuts.push(new THREE.Vector3(R() - 0.5, R() - 0.35, R() - 0.5).normalize());
  const off = seed * 1.37;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = (vnoise(v.x * 2.2 + off, v.y * 2.2, seed) + vnoise(v.y * 2.2, v.z * 2.2 + off, seed + 1) + vnoise(v.z * 2.2, v.x * 2.2 - off, seed + 2)) / 3;
    v.multiplyScalar(0.78 + 0.45 * n);
    for (const c of cuts) {
      const d = v.dot(c) - 0.72;
      if (d > 0) v.addScaledVector(c, -d);
    }
    v.y *= 0.72;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  // the sphere's UVs are fine for the bump texture; tint by height for a lighter, sun-bleached top
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = 0.62 + 0.14 * smooth(-0.4, 0.5, pos.getY(i)) + 0.16 * (vnoise(pos.getX(i) * 5, pos.getZ(i) * 5, seed + 9) - 0.5);
    col[i * 3] = t;
    col[i * 3 + 1] = t * 0.98;
    col[i * 3 + 2] = t * 0.95;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ---- placement ------------------------------------------------------------------------------------

interface Spot {
  x: number;
  z: number;
  h: number;
  slope: number;
  n: number; // 0..1 density noise
}

function scatterFeature(f: Island | Stack, spacing: number, seed: number, filter: (s: Spot) => boolean, avoid: Exclusion[]): Spot[] {
  const R = rng(seed);
  const reach = f.kind === 'island' ? f.r * 1.5 : f.r * 2;
  const out: Spot[] = [];
  const g = { gx: 0, gz: 0 };
  for (let z = f.z - reach; z <= f.z + reach; z += spacing) {
    for (let x = f.x - reach; x <= f.x + reach; x += spacing) {
      const px = x + (R() - 0.5) * spacing;
      const pz = z + (R() - 0.5) * spacing;
      const h = groundHeight(px, pz);
      if (h < -0.3) continue;
      if (avoid.some((a) => (px - a.x) ** 2 + (pz - a.z) ** 2 < a.r * a.r)) continue;
      slopeAt(px, pz, g);
      const spot: Spot = { x: px, z: pz, h, slope: Math.hypot(g.gx, g.gz), n: fbm(px * 0.06, pz * 0.06, seed, 3) };
      if (filter(spot)) out.push(spot);
    }
  }
  return out;
}

export interface Vegetation {
  group: THREE.Group;
  counts: Record<string, number>;
  /** Tops of the larger boulders: somewhere for a gull to stand. */
  perches: { x: number; y: number; z: number }[];
}

/** Palms, scrub, grass and boulders on every island. `avoid` keeps buildings and piers clear. */
export function buildVegetation(avoid: Exclusion[]): Vegetation {
  const group = new THREE.Group();
  const counts: Record<string, number> = { palms: 0, scrub: 0, grass: 0, boulders: 0 };
  const bump = detailBump();
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const pv = new THREE.Vector3();

  const islands = FEATURES.filter((f): f is Island => f.kind === 'island');
  const rocksOn = FEATURES.filter((f): f is Island | Stack => f.kind === 'island' || f.kind === 'stack');

  // ---- palms
  const palmSpots: Spot[] = [];
  for (const f of islands) {
    const R = rng(f.seed * 7);
    const spots = scatterFeature(f, 4.5, f.seed + 100, (s) => s.h > 1.0 && s.h < 4.6 && s.slope < 0.42 && s.n > 0.36 && R() < 0.5, avoid);
    palmSpots.push(...spots.slice(0, 60));
  }
  const variants = [trunkGeometry(6.2, 0.5, 1), trunkGeometry(7.6, -0.35, 2), trunkGeometry(8.6, 0.8, 3)];
  const barkTex = barkTexture();
  const barkMat = withHaze(new THREE.MeshStandardMaterial({ map: barkTex, bumpMap: barkTex, bumpScale: 1.5, roughness: 0.95 }));
  const trunkMeshes = variants.map((v) => {
    const m = new THREE.InstancedMesh(v.geo, barkMat, palmSpots.length);
    m.castShadow = true;
    m.receiveShadow = true;
    m.count = 0;
    return m;
  });
  const frondTex = frondTexture();
  const frondMat = withHaze(new THREE.MeshStandardMaterial({ map: frondTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, color: 0xdfffd0 }));
  const FRONDS = 12;
  const fronds = new THREE.InstancedMesh(frondGeometry(), frondMat, palmSpots.length * FRONDS);
  fronds.castShadow = true;
  fronds.receiveShadow = true;
  fronds.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: frondTex, alphaTest: 0.45 });
  fronds.count = 0;
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.3, 1), new THREE.MeshStandardMaterial({ color: 0x5a5a30, roughness: 1 }), palmSpots.length);
  crown.count = 0;
  const R = rng(777);
  const perVariant = [0, 0, 0];
  const palm = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  const tint = new THREE.Color();
  palmSpots.forEach((s) => {
    const vi = Math.floor(R() * 3);
    const v = variants[vi];
    const yaw = R() * Math.PI * 2;
    const scale = 0.8 + R() * 0.4;
    e.set(0, yaw, 0);
    q.setFromEuler(e);
    palm.compose(pv.set(s.x, s.h - 0.15, s.z), q, sc.set(scale, scale, scale));
    trunkMeshes[vi].setMatrixAt(perVariant[vi]++, palm);
    // crown
    local.makeTranslation(v.top.x, v.top.y, v.top.z);
    crown.setMatrixAt(crown.count++, new THREE.Matrix4().multiplyMatrices(palm, local));
    // fronds: young ones point up, older ones droop
    for (let k = 0; k < FRONDS; k++) {
      const a = (k / FRONDS) * Math.PI * 2 + (R() - 0.5) * 0.45;
      const up = k % 3 === 0 ? 0.9 + R() * 0.4 : k % 3 === 1 ? 0.2 + R() * 0.35 : -0.35 + R() * 0.3;
      const size = 0.82 + R() * 0.42;
      local.makeTranslation(v.top.x, v.top.y - 0.05, v.top.z);
      const fr = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(-up)).multiply(new THREE.Matrix4().makeScale(size, size, size));
      fronds.setMatrixAt(fronds.count++, new THREE.Matrix4().multiplyMatrices(palm, local).multiply(fr));
    }
  });
  trunkMeshes.forEach((m, i) => {
    m.count = perVariant[i];
    m.instanceMatrix.needsUpdate = true;
    group.add(m);
  });
  fronds.instanceMatrix.needsUpdate = true;
  crown.instanceMatrix.needsUpdate = true;
  group.add(fronds, crown);
  counts.palms = palmSpots.length;

  // ---- scrub (sea grape, hibiscus, thickets)
  const leafTex = leafTexture();
  const bushMat = withHaze(new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.85 }));
  const bushGeos = [bushGeometry(22, 5), bushGeometry(18, 6)];
  const scrubSpots: Spot[] = [];
  for (const f of rocksOn) {
    const Rs = rng(f.seed * 3);
    const dens = f.kind === 'island' ? 0.55 : 0.12;
    const spots = scatterFeature(f, 2.6, f.seed + 200, (s) => s.h > 1.5 && s.h < 9 && s.slope < 0.75 && s.n > 0.3 && Rs() < dens, avoid);
    scrubSpots.push(...spots.slice(0, 520));
  }
  const bushMeshes = bushGeos.map((g) => {
    const m = new THREE.InstancedMesh(g, bushMat, scrubSpots.length);
    m.count = 0;
    m.receiveShadow = true;
    return m;
  });
  scrubSpots.forEach((s) => {
    const bi = R() < 0.5 ? 0 : 1;
    const size = 0.9 + R() * 1.3 + (s.h > 3 ? 0.4 : 0);
    e.set(0, R() * 6.28, 0);
    q.setFromEuler(e);
    m4.compose(pv.set(s.x, s.h - 0.1, s.z), q, sc.set(size, size * (0.8 + R() * 0.5), size));
    const mesh = bushMeshes[bi];
    mesh.setMatrixAt(mesh.count, m4);
    tint.setHSL(0.22 + (R() - 0.5) * 0.08, 0.3 + R() * 0.25, 0.7 + R() * 0.25);
    mesh.setColorAt(mesh.count, tint);
    mesh.count++;
  });
  bushMeshes.forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    group.add(m);
  });
  counts.scrub = scrubSpots.length;

  // ---- grass tufts and dune grass
  const grassMat = withHaze(new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 }));
  const grassSpots: Spot[] = [];
  for (const f of islands) {
    const Rg = rng(f.seed * 5);
    const spots = scatterFeature(f, 1.3, f.seed + 300, (s) => s.h > 0.9 && s.h < 6 && s.slope < 0.6 && Rg() < 0.35 + 0.4 * s.n, avoid);
    grassSpots.push(...spots.slice(0, 1400));
  }
  const grass = new THREE.InstancedMesh(grassGeometry(), grassMat, grassSpots.length);
  grassSpots.forEach((s, i) => {
    const size = 0.7 + R() * 1.0;
    e.set(0, R() * 6.28, 0);
    q.setFromEuler(e);
    m4.compose(pv.set(s.x, s.h - 0.05, s.z), q, sc.set(size, size * (0.7 + R() * 0.7), size));
    grass.setMatrixAt(i, m4);
    tint.setHSL(0.17 + R() * 0.1, 0.25 + R() * 0.3, 0.72 + R() * 0.25);
    grass.setColorAt(i, tint);
  });
  grass.instanceMatrix.needsUpdate = true;
  if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
  group.add(grass);
  counts.grass = grassSpots.length;

  // ---- boulders on beaches, below cliffs and along rocky shores
  const rockMat = withHaze(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, bumpMap: bump, bumpScale: 3, roughness: 0.93, map: detailMap() }));
  const boulderGeos = [boulderGeometry(11), boulderGeometry(12), boulderGeometry(13), boulderGeometry(14)];
  const rockSpots: (Spot & { big: boolean })[] = [];
  for (const f of rocksOn) {
    const Rr = rng(f.seed * 11);
    const spots = scatterFeature(f, 2.4, f.seed + 400, (s) => (s.h > -0.25 && s.h < 2.6 && s.n > 0.4) || (s.slope > 0.8 && s.h > 0.2), []);
    for (const s of spots) if (Rr() < (f.kind === 'stack' ? 0.5 : 0.22)) rockSpots.push({ ...s, big: s.slope > 0.8 });
    if (rockSpots.length > 2600) break;
  }
  const rockMeshes = boulderGeos.map((g) => {
    const m = new THREE.InstancedMesh(g, rockMat, rockSpots.length);
    m.count = 0;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  });
  const perches: { x: number; y: number; z: number }[] = [];
  rockSpots.forEach((s) => {
    const bi = Math.floor(R() * boulderGeos.length);
    const size = (s.big ? 1.0 + R() * 1.8 : 0.35 + Math.pow(R(), 2) * 1.6) * (s.h > 0 ? 1 : 0.8);
    e.set((R() - 0.5) * 0.5, R() * 6.28, (R() - 0.5) * 0.5);
    q.setFromEuler(e);
    const sy = size * (0.7 + R() * 0.5);
    m4.compose(pv.set(s.x, s.h - size * 0.18, s.z), q, sc.set(size * (0.9 + R() * 0.5), sy, size * (0.9 + R() * 0.5)));
    if (size > 0.95 && s.h > 0.3) perches.push({ x: s.x, y: s.h - size * 0.18 + sy * 0.62, z: s.z });
    const mesh = rockMeshes[bi];
    mesh.setMatrixAt(mesh.count, m4);
    tint.setHSL(0.08 + R() * 0.04, 0.12 + R() * 0.14, 0.36 + R() * 0.2);
    mesh.setColorAt(mesh.count, tint);
    mesh.count++;
  });
  rockMeshes.forEach((m) => {
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    group.add(m);
  });
  counts.boulders = rockSpots.length;

  return { group, counts, perches };
}

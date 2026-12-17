import * as THREE from 'three';
import { BED_BOX, fbm, groundHeight, ridged, sample, type Sample } from './terrain';
import { withHaze } from './landMaterial';
import { detailBump, detailMap } from './textures';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const COL = {
  wetSand: new THREE.Color('#85734f'),
  drySand: new THREE.Color('#e4d3a4'),
  duneSand: new THREE.Color('#bdaf7c'),
  dryGrass: new THREE.Color('#9a9457'),
  scrub: new THREE.Color('#566e35'),
  forest: new THREE.Color('#33502a'),
  darkForest: new THREE.Color('#263c20'),
  rock: new THREE.Color('#7f7567'),
  rockDark: new THREE.Color('#554b41'),
  rockWarm: new THREE.Color('#94806a'),
  rockPale: new THREE.Color('#a89c88'),
  seabed: new THREE.Color('#b9ab82'),
};

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();

/** Ground colour from height, slope and noise: wet/dry sand, scrub and forest, striated rock on steep ground. */
export function groundColor(x: number, z: number, h: number, slope: number, out: THREE.Color, bed = 0): THREE.Color {
  const n1 = fbm(x * 0.07, z * 0.07, 301, 3);
  const n2 = fbm(x * 0.35, z * 0.35, 302, 3);
  if (h < -0.05) return out.copy(COL.seabed);
  // sand: darker where the swash wets it
  tmpA.copy(COL.wetSand).lerp(COL.drySand, smooth(0.05, 0.7, h + (n2 - 0.5) * 0.4));
  tmpA.lerp(COL.duneSand, smooth(0.9, 1.6, h) * 0.8);
  // vegetation takes over inland, in patches
  const veg = smooth(1.5, 2.7, h + (n1 - 0.5) * 2.6);
  tmpB.copy(COL.dryGrass).lerp(COL.scrub, smooth(0.3, 0.7, n1 + 0.15 * (n2 - 0.5)));
  tmpB.lerp(COL.forest, smooth(2.5, 5.0, h) * smooth(0.35, 0.65, n2));
  tmpB.lerp(COL.darkForest, smooth(4.5, 8.0, h) * smooth(0.45, 0.8, n1));
  out.copy(tmpA).lerp(tmpB, veg);
  // rock: steep ground and exposed cliff faces, with horizontal strata
  const strata = 0.5 + 0.5 * Math.sin(h * 6.2 + n1 * 6.0 + n2 * 1.5);
  tmpA.copy(COL.rockDark).lerp(COL.rockWarm, strata * 0.75).lerp(COL.rock, 0.3 + 0.3 * n2);
  tmpA.lerp(COL.rockPale, smooth(0.5, 0.85, ridged(x * 0.2, z * 0.2, 303, 2)) * 0.35);
  const rockK = Math.max(smooth(0.62, 1.15, slope + 0.1 * (n2 - 0.5)), smooth(0.6, 0.9, bed));
  out.lerp(tmpA, rockK);
  return out;
}

export interface TerrainBuild {
  group: THREE.Group;
  triangles: number;
}

/** Builds the land as 64 m tiles wherever the height field comes above (or close to) the sea. */
export function buildTerrain(): TerrainBuild {
  const group = new THREE.Group();
  const TILE = 64;
  const STEP = 1.5;
  const N = Math.round(TILE / STEP); // cells per tile side
  const V = N + 3; // heights incl. a 1-vertex margin for central differences
  const heights = new Float32Array(V * V);
  const beds = new Float32Array(V * V);
  const smp: Sample = { h: 0, bed: 0 };

  const map = detailMap();
  const bump = detailBump();
  const mat = withHaze(
    new THREE.MeshStandardMaterial({ vertexColors: true, map, bumpMap: bump, bumpScale: 2.2, roughness: 0.96, metalness: 0 }),
  );
  let triangles = 0;

  const x0 = Math.floor(BED_BOX.x0 / TILE) * TILE;
  const z0 = Math.floor(BED_BOX.z0 / TILE) * TILE;
  for (let tz = z0; tz < BED_BOX.z1; tz += TILE) {
    for (let tx = x0; tx < BED_BOX.x1; tx += TILE) {
      // coarse test: does this tile reach above water at all?
      let any = false;
      for (let j = 0; j <= 8 && !any; j++) for (let i = 0; i <= 8; i++) if (groundHeight(tx + (i * TILE) / 8, tz + (j * TILE) / 8) > -0.6) { any = true; break; }
      if (!any) continue;

      for (let j = 0; j < V; j++) {
        for (let i = 0; i < V; i++) {
          sample(tx + (i - 1) * STEP, tz + (j - 1) * STEP, smp);
          heights[j * V + i] = smp.h;
          beds[j * V + i] = smp.bed;
        }
      }
      const verts = (N + 1) * (N + 1);
      const pos = new Float32Array(verts * 3);
      const nor = new Float32Array(verts * 3);
      const col = new Float32Array(verts * 3);
      const uv = new Float32Array(verts * 2);
      const c = new THREE.Color();
      let k = 0;
      for (let j = 0; j <= N; j++) {
        for (let i = 0; i <= N; i++, k++) {
          const hi = (j + 1) * V + (i + 1);
          const h = heights[hi];
          const x = tx + i * STEP;
          const z = tz + j * STEP;
          const gx = (heights[hi + 1] - heights[hi - 1]) / (2 * STEP);
          const gz = (heights[hi + V] - heights[hi - V]) / (2 * STEP);
          const len = Math.hypot(gx, 1, gz);
          pos[k * 3] = x;
          pos[k * 3 + 1] = Math.max(h, -1.2);
          pos[k * 3 + 2] = z;
          nor[k * 3] = -gx / len;
          nor[k * 3 + 1] = 1 / len;
          nor[k * 3 + 2] = -gz / len;
          groundColor(x, z, h, Math.hypot(gx, gz), c, beds[hi]);
          col[k * 3] = c.r * 1.25;
          col[k * 3 + 1] = c.g * 1.25;
          col[k * 3 + 2] = c.b * 1.25;
          uv[k * 2] = x * 0.11;
          uv[k * 2 + 1] = z * 0.11;
        }
      }
      const idx: number[] = [];
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const h00 = heights[(j + 1) * V + i + 1];
          const h10 = heights[(j + 1) * V + i + 2];
          const h01 = heights[(j + 2) * V + i + 1];
          const h11 = heights[(j + 2) * V + i + 2];
          if (Math.max(h00, h10, h01, h11) < -1.0) continue;
          const a = j * (N + 1) + i;
          const b = a + 1;
          const d = a + N + 1;
          const e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
      }
      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      triangles += idx.length / 3;
    }
  }
  return { group, triangles };
}

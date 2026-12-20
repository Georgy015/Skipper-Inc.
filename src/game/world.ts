import * as THREE from 'three';
import { waterHeight } from '../ocean/waves';
import { PLACES, type Place } from './missions';
import { buildPorts, type PierSegment } from './port';
import { buildTerrain } from './terrainMesh';
import { bakeBedTexture, BED_BOX, groundHeight, slopeAt } from './terrain';
import { withHaze } from './landMaterial';
import { buildVegetation } from './vegetation';

interface Collider {
  x: number;
  z: number;
  r: number;
}

export interface Contact {
  /** Speed (m/s) into solid ground this frame, 0 if none. */
  impact: number;
  /** 0..1 how much of the hull is dragging through very shallow water. */
  scrape: number;
}

/** Depth (m) at which the keel starts to touch, and below which the hull is aground. */
export const SCRAPE_DEPTH = 0.75;
export const GROUND_DEPTH = 0.3;

/** How a hull meets the seabed and obstacles: probe points ahead / astern, extra draft and clearance. */
export interface HullFit {
  ahead: number;
  astern: number;
  extraDraft: number;
  margin: number;
}
export const SKIFF_FIT: HullFit = { ahead: 1.9, astern: 1.8, extraDraft: 0, margin: 1.5 };

/** The land and everything on it, the delivery marker, and contact with the sea floor. */
export class World {
  readonly group = new THREE.Group();
  readonly bedTexture: THREE.DataTexture;
  stats = { triangles: 0, palms: 0, scrub: 0, boulders: 0, grass: 0 };
  private readonly colliders: Collider[] = [];
  private piers: PierSegment[] = [];
  perches: { x: number; y: number; z: number }[] = [];
  private readonly marker = new THREE.Group();
  private readonly buoys: THREE.Mesh[] = [];
  private readonly beam: THREE.Mesh;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly ringR = 15;
  private markerPlace?: Place;
  private readonly floaters: THREE.Group[] = [];

  constructor() {
    this.bedTexture = bakeBedTexture();

    const terrain = buildTerrain();
    this.group.add(terrain.group);
    this.stats.triangles = terrain.triangles;

    const ports = buildPorts(PLACES);
    this.group.add(ports.group);
    this.piers = ports.piers;

    const veg = buildVegetation(ports.exclusions);
    this.group.add(veg.group);
    Object.assign(this.stats, veg.counts);
    this.perches = veg.perches;

    for (const p of Object.values(PLACES)) {
      if (p.id === 'rig') this.addRig(p);
      else if (p.id === 'reef' || p.id === 'coral' || p.id === 'wreck') this.addFlag(p);
      if (p.id === 'wreck') this.addWreck(p);
    }

    // ---- active marker: ring of bobbing buoys and a tall light beam
    const buoyGeo = new THREE.CylinderGeometry(0.16, 0.34, 1.0, 12);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd9531e, roughness: 0.45 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.45 });
    for (let i = 0; i < 12; i++) {
      const b = new THREE.Mesh(buoyGeo, i % 2 ? bodyMat : whiteMat);
      b.castShadow = true;
      this.buoys.push(b);
      this.marker.add(b);
    }
    // a soft shaft of light: fades towards the top and at the silhouette edges, never a solid wall
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uOpacity: { value: 0.3 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() { vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uOpacity; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main() {
          float edge = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
          edge = edge * sqrt(edge);
          float up = clamp(1.0 - vUv.y, 0.0, 1.0);
          float a = clamp(uOpacity * edge * up * sqrt(up) * (0.35 + 0.65 * up), 0.0, 1.0);
          gl_FragColor = vec4(vec3(1.8, 1.25, 0.45) * a, a);
        }`,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, 120, 24, 1, true), this.beamMat);
    this.beam.position.y = 55;
    this.marker.add(this.beam);
    this.marker.visible = false;
    this.group.add(this.marker);
  }

  // ---- markers -------------------------------------------------------------------------------

  showMarker(place: Place | undefined): void {
    this.markerPlace = place;
    this.marker.visible = !!place;
  }

  update(t: number, boatX: number, boatZ: number): void {
    for (const f of this.floaters) f.position.y = waterHeight(f.position.x, f.position.z, t) - 0.2;
    const p = this.markerPlace;
    if (!p) return;
    const { x, z } = p.dock;
    this.marker.position.set(x, 0, z);
    for (let i = 0; i < this.buoys.length; i++) {
      const a = (i / this.buoys.length) * Math.PI * 2;
      const bx = x + Math.cos(a) * this.ringR;
      const bz = z + Math.sin(a) * this.ringR;
      this.buoys[i].position.set(Math.cos(a) * this.ringR, waterHeight(bx, bz, t) + 0.3, Math.sin(a) * this.ringR);
    }
    this.beam.position.y = waterHeight(x, z, t) + 55;
    const d = Math.hypot(boatX - x, boatZ - z);
    this.beamMat.uniforms.uOpacity.value = 0.5 * Math.min(1, Math.max(0, (d - 25) / 60));
  }

  // ---- contact with the sea floor and the land ---------------------------------------------------

  private readonly g = { gx: 0, gz: 0 };

  /**
   * Keeps the hull out of land and piers and drags it through shallows. Works on the boat's centre
   * and its bow and stern, so a long hull grounds on the first thing it touches.
   */
  collide(pos: THREE.Vector3, vel: THREE.Vector3, fwd: THREE.Vector3, dt: number, fit: HullFit = SKIFF_FIT): Contact {
    let impact = 0;
    let scrape = 0;
    const pts: [number, number][] = [[pos.x, pos.z], [pos.x + fwd.x * fit.ahead, pos.z + fwd.z * fit.ahead], [pos.x - fwd.x * fit.astern, pos.z - fwd.z * fit.astern]];
    const scrapeDepth = SCRAPE_DEPTH + fit.extraDraft;
    const groundDepth = GROUND_DEPTH + fit.extraDraft;
    for (const [px, pz] of pts) {
      const h = groundHeight(px, pz);
      const depth = -h;
      if (depth > scrapeDepth) continue;
      scrape = Math.max(scrape, 1 - Math.min(1, Math.max(0, (depth - groundDepth) / (scrapeDepth - groundDepth))));
      if (depth < groundDepth) {
        // aground: push back out along the downhill direction and kill the speed into the bank
        slopeAt(px, pz, this.g);
        const gl = Math.hypot(this.g.gx, this.g.gz);
        if (gl < 0.02) continue;
        const nx = this.g.gx / gl; // towards higher ground
        const nz = this.g.gz / gl;
        const push = Math.min(2.0, (groundDepth - depth) / Math.max(gl, 0.12));
        pos.x -= nx * push;
        pos.z -= nz * push;
        const into = vel.x * nx + vel.z * nz;
        if (into > 0) {
          vel.x -= nx * into * 1.3;
          vel.z -= nz * into * 1.3;
          impact = Math.max(impact, into);
        }
      }
    }
    if (scrape > 0) {
      // keel dragging on sand: strong, speed-sensitive friction
      const k = Math.exp(-dt * (0.6 + 3.8 * scrape));
      vel.x *= k;
      vel.z *= k;
    }
    for (const c of this.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + fit.margin;
      if (d < min && d > 1e-3) {
        const nx = dx / d;
        const nz = dz / d;
        pos.x = c.x + nx * min;
        pos.z = c.z + nz * min;
        const into = -(vel.x * nx + vel.z * nz);
        if (into > 0) {
          vel.x += nx * into * 1.35;
          vel.z += nz * into * 1.35;
          vel.multiplyScalar(0.85);
          impact = Math.max(impact, into);
        }
      }
    }
    for (const s of this.piers) {
      const ex = s.bx - s.ax;
      const ez = s.bz - s.az;
      const len2 = ex * ex + ez * ez;
      const u = Math.min(1, Math.max(0, ((pos.x - s.ax) * ex + (pos.z - s.az) * ez) / len2));
      const cx = s.ax + ex * u;
      const cz = s.az + ez * u;
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d = Math.hypot(dx, dz);
      const min = s.half + 0.9;
      if (d < min && d > 1e-3) {
        const nx = dx / d;
        const nz = dz / d;
        pos.x = cx + nx * min;
        pos.z = cz + nz * min;
        const into = -(vel.x * nx + vel.z * nz);
        if (into > 0) {
          vel.x += nx * into * 1.3;
          vel.z += nz * into * 1.3;
          impact = Math.max(impact, into);
        }
      }
    }
    return { impact, scrape };
  }

  // ---- offshore structures -----------------------------------------------------------------------

  /** Open-water drop-off (dive site / fishing ground): a flag buoy. */
  private addFlag(p: Place): void {
    const g = new THREE.Group();
    g.position.set(p.dock.x, 0, p.dock.z);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4, 8), new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.5 }));
    mast.position.y = 2;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.95), new THREE.MeshStandardMaterial({ color: p.id === 'coral' || p.id === 'wreck' ? 0xc4262d : 0xe8b52c, side: THREE.DoubleSide, roughness: 0.8 }));
    flag.position.set(0.75, 3.4, 0);
    const float = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 0.7, 16), new THREE.MeshStandardMaterial({ color: 0xd9531e, roughness: 0.5 }));
    float.position.y = 0.2;
    g.add(mast, flag, float);
    this.group.add(g);
    this.floaters.push(g);
  }

  /** The Santa Marta: a rusting steamer, bow up on the bank, with a broken mast and a wheelhouse above the waves. */
  private addWreck(p: Place): void {
    const g = new THREE.Group();
    g.position.set(p.dock.x - 55, 0, p.dock.z);
    g.rotation.y = 0.5;
    const rust = withHaze(new THREE.MeshStandardMaterial({ color: 0x7a4a33, roughness: 0.9, metalness: 0.2 }));
    const dark = withHaze(new THREE.MeshStandardMaterial({ color: 0x3b3430, roughness: 0.9 }));
    const wood = withHaze(new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.95 }));
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    // hull: two tilted slabs forming a V, listing to one side, bow lifted out of the water
    const hull = new THREE.Group();
    hull.rotation.set(-0.12, 0, 0.28);
    hull.position.y = -1.6;
    g.add(hull);
    const hAdd = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, 0, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      hull.add(m);
    };
    hAdd(new THREE.BoxGeometry(0.4, 3.4, 20), rust, -2.2, 1.0, 0, 0, 0.38);
    hAdd(new THREE.BoxGeometry(0.4, 3.4, 20), rust, 2.2, 1.0, 0, 0, -0.38);
    hAdd(new THREE.BoxGeometry(5.2, 0.3, 14), dark, 0, 2.2, 2.5);
    // bow: a pointed prow rising high
    const prow = new THREE.Mesh(new THREE.ConeGeometry(2.6, 7, 4), rust);
    prow.rotation.set(Math.PI / 2 + 0.3, Math.PI / 4, 0);
    prow.position.set(0, 2.6, -13);
    prow.castShadow = true;
    hull.add(prow);
    // exposed ribs of the broken stern
    for (let i = 0; i < 5; i++) {
      hAdd(new THREE.BoxGeometry(0.18, 3.2, 0.18), dark, -2.1, 1.2, 4 + i * 1.6, 0, 0.38);
      hAdd(new THREE.BoxGeometry(0.18, 3.2, 0.18), dark, 2.1, 1.2, 4 + i * 1.6, 0, -0.38);
    }
    // wheelhouse and a snapped mast
    hAdd(new THREE.BoxGeometry(3.2, 2.4, 3.6), wood, 0, 3.6, -1.5);
    hAdd(new THREE.BoxGeometry(3.4, 0.2, 3.8), dark, 0, 4.9, -1.5);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 9, 8), wood);
    mast.position.set(0, 6.5, -6);
    mast.rotation.set(0.08, 0, -0.25);
    mast.castShadow = true;
    hull.add(mast);
    add(new THREE.CylinderGeometry(0.1, 0.1, 5, 6), dark, 1.5, 3.0, 6, 1.2, 0, 0.6);
    this.group.add(g);
  }

  private addRig(p: Place): void {
    const g = new THREE.Group();
    g.position.set(p.dock.x + 22, 0, p.dock.z - 12);
    const steel = withHaze(new THREE.MeshStandardMaterial({ color: 0x6a7782, roughness: 0.55, metalness: 0.55 }));
    const paint = withHaze(new THREE.MeshStandardMaterial({ color: 0xc8c5bb, roughness: 0.7, metalness: 0.2 }));
    const orange = withHaze(new THREE.MeshStandardMaterial({ color: 0xd9531e, roughness: 0.6, metalness: 0.2 }));
    const add = (mesh: THREE.Mesh) => {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    // lattice legs: four columns braced with diagonals
    for (const sx of [-7, 7]) {
      for (const sz of [-5, 5]) {
        const leg = add(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 16, 12), steel));
        leg.position.set(sx, 4.5, sz);
      }
    }
    for (const y of [0.5, 4.5, 8.5]) {
      for (const [ax, az, bx, bz] of [[-7, -5, 7, -5], [-7, 5, 7, 5], [-7, -5, -7, 5], [7, -5, 7, 5]]) {
        const len = Math.hypot(bx - ax, bz - az);
        const brace = add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 8), steel));
        brace.position.set((ax + bx) / 2, y, (az + bz) / 2);
        brace.rotation.set(az === bz ? 0 : Math.PI / 2, 0, az === bz ? Math.PI / 2 : 0);
      }
    }
    const deck = add(new THREE.Mesh(new THREE.BoxGeometry(19, 0.9, 15), paint));
    deck.position.y = 12.5;
    const lower = add(new THREE.Mesh(new THREE.BoxGeometry(17, 0.5, 13), steel));
    lower.position.y = 11.7;
    // accommodation block, helideck, crane, derrick and flare
    const cab = add(new THREE.Mesh(new THREE.BoxGeometry(6, 3.4, 5), paint));
    cab.position.set(-4.5, 14.6, 1);
    const cabTop = add(new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.3, 5.4), orange));
    cabTop.position.set(-4.5, 16.45, 1);
    const heli = add(new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.3, 32), orange));
    heli.position.set(-4.5, 16.9, 1);
    const glass = new THREE.MeshStandardMaterial({ color: 0x14212b, roughness: 0.08, metalness: 0.2 });
    for (let i = 0; i < 4; i++) {
      const w = add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.05), glass));
      w.position.set(-6.4 + i * 1.3, 15.0, 3.52);
    }
    const derrick = add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 2.0, 20, 4, 1, true), steel));
    derrick.position.set(4.5, 22.5, -1);
    derrick.rotation.y = Math.PI / 4;
    const crane = add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 12), orange));
    crane.position.set(7, 18, 4);
    crane.rotation.x = -0.35;
    const boom = add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 5, 0.9), orange));
    boom.position.set(7, 15, 7.5);
    const flareBoom = add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 14, 8), steel));
    flareBoom.position.set(10, 20, -6);
    flareBoom.rotation.z = -0.5;
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2, 0.5) }));
    flame.position.set(13.4, 26.6, -6);
    flame.scale.y = 1.8;
    g.add(flame);
    for (const [x, z] of [[-9.2, -7.2], [9.2, 7.2]]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 4, 1.5) }));
      lamp.position.set(x, 13.2, z);
      g.add(lamp);
    }
    this.group.add(g);
    this.colliders.push({ x: p.dock.x + 22, z: p.dock.z - 12, r: 9 });
  }
}

export { BED_BOX };

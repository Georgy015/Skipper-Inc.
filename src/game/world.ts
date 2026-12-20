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
      if (p.kind === 'port' || p.kind === 'home') this.addMooringBuoys(p);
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

  /** A ring of small bobbing buoys that shows where to slow down and moor at a harbour. */
  private addMooringBuoys(p: Place): void {
    const geo = new THREE.CylinderGeometry(0.16, 0.34, 1.0, 12);
    const red = new THREE.MeshStandardMaterial({ color: 0xd9531e, roughness: 0.45 });
    const white = new THREE.MeshStandardMaterial({ color: 0xf1ede2, roughness: 0.45 });
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.2;
      const x = p.dock.x + Math.cos(a) * this.ringR;
      const z = p.dock.z + Math.sin(a) * this.ringR;
      if (groundHeight(x, z) > -0.8) continue; // not on the beach or shoal
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const m = new THREE.Mesh(geo, i % 2 ? red : white);
      m.position.y = 0.3;
      m.castShadow = true;
      g.add(m);
      this.group.add(g);
      this.floaters.push(g);
    }
  }

  /** The Santa Marta: a rusting 40 m trawler lying on the bank, stern awash, wheelhouse and masts standing out of the sea. */
  private addWreck(p: Place): void {
    const cx = p.dock.x - 60;
    const cz = p.dock.z;
    const yaw = 0.5;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = yaw;
    const rust = withHaze(new THREE.MeshStandardMaterial({ color: 0xa4502a, roughness: 0.9, metalness: 0.25 }));
    const rust2 = withHaze(new THREE.MeshStandardMaterial({ color: 0xc0692f, roughness: 0.9, metalness: 0.2 }));
    const dark = withHaze(new THREE.MeshStandardMaterial({ color: 0x3a2f2a, roughness: 0.95 }));
    const glass = withHaze(new THREE.MeshStandardMaterial({ color: 0x12181c, roughness: 0.3 }));
    const hullG = new THREE.Group();
    hullG.rotation.set(0.05, 0, 0.14); // stern down, list to starboard
    hullG.position.y = -2.9;
    g.add(hullG);
    const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      hullG.add(m);
      return m;
    };
    // hull plating: plan outline (pointed bow at -z), extruded upward with the deck well cut out
    const outline = (half: number, bow: number, stern: number, hs: number): THREE.Shape => {
      const s = new THREE.Shape(); // shape y = -z
      s.moveTo(0, -bow);
      s.bezierCurveTo(half * 0.5, -bow + 3, half, -bow + 10, half, -bow + 17);
      s.lineTo(half, -stern + 4);
      s.lineTo(hs, -stern);
      s.lineTo(-hs, -stern);
      s.lineTo(-half, -stern + 4);
      s.lineTo(-half, -bow + 17);
      s.bezierCurveTo(-half, -bow + 10, -half * 0.5, -bow + 3, 0, -bow);
      return s;
    };
    const shell = outline(4.6, -20, 20, 3.8);
    const well = outline(4.0, -19, 19.4, 3.3);
    // deck well: an opening from the wheelhouse aft; the bow stays decked over
    const wellPath = new THREE.Path();
    wellPath.moveTo(-3.7, 3);
    wellPath.lineTo(3.7, 3);
    wellPath.lineTo(3.4, -19);
    wellPath.lineTo(-3.4, -19);
    wellPath.lineTo(-3.7, 3);
    shell.holes.push(wellPath);
    const wallGeo = new THREE.ExtrudeGeometry(shell, { depth: 4.5, bevelEnabled: false });
    wallGeo.rotateX(-Math.PI / 2);
    put(wallGeo, rust, 0, 0, 0);
    const keelGeo = new THREE.ExtrudeGeometry(outline(4.6, -20, 20, 3.8), { depth: 0.3, bevelEnabled: false });
    keelGeo.rotateX(-Math.PI / 2);
    put(keelGeo, dark, 0, 0, 0);
    // inner walls of the well in a different rust, the floor of the hold darker
    const innerGeo = new THREE.ExtrudeGeometry(new THREE.Shape(wellPath.getPoints()), { depth: 0.3, bevelEnabled: false });
    innerGeo.rotateX(-Math.PI / 2);
    put(innerGeo, dark, 0, 1.4, 0);
    void well;
    // bulwark / hull seam stripes
    put(new THREE.BoxGeometry(9.4, 0.25, 36), rust2, 0, 3.4, 1.5).scale.set(0.98, 1, 0.9);
    // wheelhouse near the bow: walls, window bands, overhanging roof
    put(new THREE.BoxGeometry(5.2, 3.2, 4.2), rust2, 0, 6.1, -9.4);
    for (const [wx, wz, w, d] of [[0, -11.52, 4.2, 0.1], [2.62, -9.4, 0.1, 3.2], [-2.62, -9.4, 0.1, 3.2]] as const) put(new THREE.BoxGeometry(w, 1.0, d), glass, wx, 6.5, wz);
    put(new THREE.BoxGeometry(6.0, 0.3, 5.4), rust, 0, 7.9, -9.6);
    put(new THREE.BoxGeometry(1.2, 2.6, 0.2), dark, 1.5, 5.8, -7.28); // door opening
    // fore mast with crosstree, leaning
    put(new THREE.CylinderGeometry(0.16, 0.24, 14, 8), rust, 0, 12.5, -13, -0.05, 0, 0.12);
    put(new THREE.BoxGeometry(4.4, 0.18, 0.18), dark, 0.5, 15.5, -13.2, 0, 0, 0.12);
    // boom lying along the well
    put(new THREE.CylinderGeometry(0.12, 0.14, 15, 8), rust, 1.6, 8.0, -2.5, Math.PI / 2 - 0.35, 0, 0);
    // rear gantry (A-frame trawl gantry) near the awash stern
    for (const sx of [-3.2, 3.2]) put(new THREE.CylinderGeometry(0.2, 0.28, 8, 8), rust, sx, 7.5, 14, 0, 0, sx > 0 ? 0.28 : -0.28);
    put(new THREE.BoxGeometry(8.2, 0.4, 0.5), rust2, 0, 11.4, 14);
    put(new THREE.BoxGeometry(5.0, 0.2, 4.0), rust, 0, 11.7, 15);
    // torn plates sticking up along the broken port side
    for (let i = 0; i < 5; i++) put(new THREE.BoxGeometry(0.2, 2.2 + (i % 2), 3), rust, -4.5, 5.4, 4 + i * 3, 0, 0, 0.25 + i * 0.06);
    this.group.add(g);

    // solid: a keel-line segment (the same collision the piers use) covering the hull, so boats bump and slide along it
    const ux = Math.sin(yaw);
    const uz = Math.cos(yaw);
    this.piers.push({ ax: cx - ux * 19, az: cz - uz * 19, bx: cx + ux * 19, bz: cz + uz * 19, half: 4.4 });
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

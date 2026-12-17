import * as THREE from 'three';
import { waterHeight } from '../ocean/waves';
import { PLACES, type Place } from './missions';

/** Deterministic pseudo-random so islands look the same every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const hash = (str: string): number => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
};

const COL = {
  sand: new THREE.Color('#e9d9a3'),
  grass: new THREE.Color('#4fa55a'),
  grass2: new THREE.Color('#2f7d4a'),
  rock: new THREE.Color('#8a8f94'),
};

interface Collider {
  x: number;
  z: number;
  r: number;
}

/** Low-poly islands, ports and the delivery markers. Land is solid: the boat bounces off it. */
export class World {
  readonly group = new THREE.Group();
  private readonly colliders: Collider[] = [];
  private readonly marker = new THREE.Group();
  private readonly buoys: THREE.Mesh[] = [];
  private readonly beam: THREE.Mesh;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly ringR = 15;
  private markerPlace?: Place;

  constructor() {
    for (const p of Object.values(PLACES)) {
      if (p.island) this.addIsland(p);
      else if (p.id === 'rig') this.addRig(p);
      else this.addFlag(p);
    }

    // ---- active marker: ring of bobbing buoys and a tall light beam
    const buoyGeo = new THREE.ConeGeometry(0.35, 1.0, 10);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xff6b2c, roughness: 0.5 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    for (let i = 0; i < 12; i++) {
      const b = new THREE.Mesh(buoyGeo, i % 2 ? bodyMat : whiteMat);
      this.buoys.push(b);
      this.marker.add(b);
    }
    this.beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.15, 0.35), transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 120, 20, 1, true), this.beamMat);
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
    const p = this.markerPlace;
    if (!p) return;
    const { x, z } = p.dock;
    this.marker.position.set(x, 0, z);
    for (let i = 0; i < this.buoys.length; i++) {
      const a = (i / this.buoys.length) * Math.PI * 2;
      const bx = x + Math.cos(a) * this.ringR;
      const bz = z + Math.sin(a) * this.ringR;
      this.buoys[i].position.set(Math.cos(a) * this.ringR, waterHeight(bx, bz, t) + 0.25, Math.sin(a) * this.ringR);
    }
    this.beam.position.y = waterHeight(x, z, t) + 55;
    // the beam fades out when you are close so it never blocks the view
    const d = Math.hypot(boatX - x, boatZ - z);
    this.beamMat.opacity = 0.3 * Math.min(1, Math.max(0, (d - 25) / 60));
  }

  // ---- collisions ----------------------------------------------------------------------------

  /**
   * Pushes the boat out of any island and removes the speed going into it.
   * Returns the speed of the impact (m/s), 0 if nothing was hit.
   */
  collide(pos: THREE.Vector3, vel: THREE.Vector3): number {
    let hit = 0;
    for (const c of this.colliders) {
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const d = Math.hypot(dx, dz);
      const min = c.r + 1.5;
      if (d < min && d > 1e-3) {
        const nx = dx / d;
        const nz = dz / d;
        pos.x = c.x + nx * min;
        pos.z = c.z + nz * min;
        const into = -(vel.x * nx + vel.z * nz);
        if (into > 0) {
          vel.x += nx * into * 1.35; // bounce a little
          vel.z += nz * into * 1.35;
          vel.multiplyScalar(0.85);
          hit = Math.max(hit, into);
        }
      }
    }
    return hit;
  }

  // ---- builders ------------------------------------------------------------------------------

  private addIsland(p: Place): void {
    const isl = p.island!;
    const rand = rng(hash(p.id));
    const g = new THREE.Group();
    g.position.set(isl.x, 0, isl.z);

    // terrain: flattened, noisy sphere; colour by height (sand -> grass -> rock)
    const geo = new THREE.SphereGeometry(1, 40, 20);
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const top = isl.h;
    const seedA = rand() * 10;
    const seedB = rand() * 10;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ang = Math.atan2(z, x);
      const wob = 1 + 0.1 * Math.sin(ang * 3 + seedA) + 0.06 * Math.sin(ang * 5 + seedB) + 0.03 * Math.sin(ang * 9 + seedA * 2);
      const r = isl.r * wob;
      const h = y > 0 ? top * y * (0.85 + 0.15 * Math.sin(x * 4 + seedB) * Math.cos(z * 4 + seedA)) : -3 * -y;
      pos.setXYZ(i, x * r, h - 1.2, z * r);
      const world = h - 1.2;
      if (world < 1.2) c.copy(COL.sand);
      else if (world < top * 0.55) c.copy(COL.grass);
      else c.copy(COL.grass2).lerp(COL.rock, Math.min(1, (world - top * 0.55) / (top * 0.5)));
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true })));
    this.colliders.push({ x: isl.x, z: isl.z, r: isl.r * 1.12 });

    // palms
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f9b4f, roughness: 0.8, flatShading: true });
    const palms = Math.round(isl.r / 6);
    for (let i = 0; i < palms; i++) {
      const a = rand() * Math.PI * 2;
      const rr = isl.r * (0.25 + rand() * 0.5);
      const px = Math.cos(a) * rr;
      const pz = Math.sin(a) * rr;
      const ph = this.heightAt(isl, px, pz);
      if (ph < 1.4) continue;
      const tree = new THREE.Group();
      const hgt = 3 + rand() * 2.5;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, hgt, 6), trunkMat);
      trunk.position.y = hgt / 2;
      tree.add(trunk);
      for (let k = 0; k < 6; k++) {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2.2, 4), leafMat);
        const la = (k / 6) * Math.PI * 2;
        leaf.position.set(Math.cos(la) * 0.9, hgt - 0.1, Math.sin(la) * 0.9);
        leaf.rotation.set(Math.sin(la) * 1.2, 0, -Math.cos(la) * 1.2);
        tree.add(leaf);
      }
      tree.position.set(px, ph - 0.2, pz);
      g.add(tree);
    }

    if (isl.port) this.addPort(g, p, isl, rand);
    this.group.add(g);
  }

  /** Approximate terrain height (above sea) at an island-local point. */
  private heightAt(isl: NonNullable<Place['island']>, x: number, z: number): number {
    const d = Math.hypot(x, z) / isl.r;
    if (d >= 1) return -1;
    const y = Math.sqrt(Math.max(0, 1 - d * d));
    return isl.h * y * 0.85 - 1.2;
  }

  private addPort(g: THREE.Group, p: Place, isl: NonNullable<Place['island']>, rand: () => number): void {
    // the pier points from the island towards the dock point
    const dx = p.dock.x - isl.x;
    const dz = p.dock.z - isl.z;
    const dist = Math.hypot(dx, dz);
    const ang = Math.atan2(dz, dx);
    const ux = dx / dist;
    const uz = dz / dist;
    const pierLen = dist - isl.r * 0.55 - 9; // stops short of the mooring ring
    const start = isl.r * 0.55;
    const deckMat = new THREE.MeshStandardMaterial({ color: 0xb98550, roughness: 0.85 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x5c3d22, roughness: 0.9 });

    const pier = new THREE.Group();
    pier.position.set(ux * start, 0, uz * start);
    pier.rotation.y = -ang;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(pierLen, 0.25, 3.2), deckMat);
    deck.position.set(pierLen / 2, 1.6, 0);
    pier.add(deck);
    for (let i = 0; i <= pierLen; i += 4) {
      for (const s of [-1.4, 1.4]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 3.4, 6), postMat);
        post.position.set(i, 0.2, s);
        pier.add(post);
      }
    }
    // end platform with a lantern post
    const end = new THREE.Mesh(new THREE.BoxGeometry(5, 0.25, 6), deckMat);
    end.position.set(pierLen + 1, 1.6, 0);
    pier.add(end);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.8) }));
    lamp.position.set(pierLen + 2.6, 3.4, 2.6);
    const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.9, 6), postMat);
    lampPost.position.set(pierLen + 2.6, 2.6, 2.6);
    pier.add(lamp, lampPost);
    g.add(pier);

    // little harbour houses behind the pier
    const colours = [0xff6b2c, 0xffc42e, 0xfef0c3, 0x00cde9, 0xf26a8d];
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x9c3b2a, roughness: 0.8 });
    const houses = 5 + Math.round(rand() * 2);
    for (let i = 0; i < houses; i++) {
      const a = ang + Math.PI + (rand() - 0.5) * 2.2;
      const rr = isl.r * (0.15 + rand() * 0.32);
      const hx = Math.cos(a) * rr;
      const hz = Math.sin(a) * rr;
      const gy = this.heightAt(isl, hx, hz);
      if (gy < 1.5) continue;
      const house = new THREE.Group();
      const w = 3.6 + rand() * 2.2;
      const d = 3.2 + rand() * 1.8;
      const hh = 2.6 + rand() * 1.4;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), new THREE.MeshStandardMaterial({ color: colours[i % colours.length], roughness: 0.85 }));
      body.position.y = hh / 2;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 1.6, 4), roofMat);
      roof.position.y = hh + 0.8;
      roof.rotation.y = Math.PI / 4;
      house.add(body, roof);
      house.position.set(hx, gy - 0.2, hz);
      house.rotation.y = rand() * Math.PI;
      g.add(house);
    }

    // lighthouse on Georgetown
    if (p.id === 'georgetown') {
      const lh = new THREE.Group();
      const redMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.6 });
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
      for (let i = 0; i < 4; i++) {
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(1.5 - i * 0.18, 1.7 - i * 0.18, 3.2, 14), i % 2 ? redMat : whiteMat);
        seg.position.y = 1.6 + i * 3.2;
        lh.add(seg);
      }
      const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.3, 14), new THREE.MeshStandardMaterial({ color: 0x222831 }));
      gallery.position.y = 13.1;
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.6, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.2, 1.2) }));
      lantern.position.y = 14.1;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.3, 1.3, 12), redMat);
      cap.position.y = 15.5;
      lh.add(gallery, lantern, cap);
      lh.position.set(isl.r * 0.1, isl.h * 0.8 - 1.4, -isl.r * 0.2);
      g.add(lh);
    }
  }

  /** Open-water drop-off (dive site / fishing ground): a flag buoy. */
  private addFlag(p: Place): void {
    const g = new THREE.Group();
    g.position.set(p.dock.x, 0, p.dock.z);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), new THREE.MeshStandardMaterial({ color: 0xdddddd }));
    mast.position.y = 2;
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), new THREE.MeshStandardMaterial({ color: p.id === 'coral' ? 0xd62828 : 0xffc42e, side: THREE.DoubleSide }));
    flag.position.set(0.8, 3.4, 0);
    const float = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), new THREE.MeshStandardMaterial({ color: 0xff6b2c }));
    g.add(mast, flag, float);
    g.userData.flag = true;
    g.position.y = 0;
    this.group.add(g);
    this.floaters.push(g);
  }

  private addRig(p: Place): void {
    const g = new THREE.Group();
    g.position.set(p.dock.x + 22, 0, p.dock.z - 12);
    const steel = new THREE.MeshStandardMaterial({ color: 0x5b6b78, roughness: 0.6, metalness: 0.4 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(18, 1, 14), steel);
    deck.position.y = 10;
    g.add(deck);
    for (const sx of [-7, 7]) {
      for (const sz of [-5, 5]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 14, 8), steel);
        leg.position.set(sx, 3, sz);
        g.add(leg);
      }
    }
    const cab = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 5), new THREE.MeshStandardMaterial({ color: 0xff6b2c, roughness: 0.7 }));
    cab.position.set(-4, 12, 0);
    const derrick = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.8, 16, 4), steel);
    derrick.position.set(4, 19, 0);
    const flare = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.4) }));
    flare.position.set(8, 28, 0);
    g.add(cab, derrick, flare);
    this.group.add(g);
    this.colliders.push({ x: p.dock.x + 22, z: p.dock.z - 12, r: 9 });
  }

  private readonly floaters: THREE.Group[] = [];

  /** Flag buoys ride the waves. */
  bobFloaters(t: number): void {
    for (const f of this.floaters) {
      f.position.y = waterHeight(f.position.x, f.position.z, t) - 0.2;
    }
  }
}

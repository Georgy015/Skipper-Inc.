import * as THREE from 'three';
import { C } from '../palette';

/** Placeholder low-poly fishing boat (6 m). Replaced later by the supplied boat art. */
export function buildBoat(): THREE.Group {
  const g = new THREE.Group();
  const mat = (color: number, rough = 0.55) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05, flatShading: true });

  const outline = (scale: number): THREE.Shape => {
    const pts: [number, number][] = [
      [-0.95, -3], [0.95, -3], [1.1, -1], [1.1, 0.8], [0.6, 2.2], [0, 3.1], [-0.6, 2.2], [-1.1, 0.8], [-1.1, -1],
    ];
    const s = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? s.lineTo(x * scale, y) : s.moveTo(x * scale, y)));
    return s;
  };
  const slab = (scale: number, h: number, y: number, color: number) => {
    const geo = new THREE.ExtrudeGeometry(outline(scale), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat(color));
    m.position.y = y;
    m.castShadow = true;
    g.add(m);
  };
  // rotateX(-90deg) maps (x,y,z)->(x,z,-y): shape +y (bow) lands on -Z, extrusion on +Y
  slab(0.82, 0.3, -0.4, C.navy); // antifouling
  slab(0.97, 0.1, -0.1, C.orange); // waterline stripe
  slab(1.0, 0.5, 0.0, 0xffffff); // topsides

  // deck, cabin, windshield, roof
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, rough = 0.55) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, rough));
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  box(1.5, 0.95, 1.7, 0, 0.98, 0.6, 0xffffff); // cabin
  box(1.4, 0.45, 0.06, 0, 1.15, -0.28, 0x67e3ff, 0.15).rotation.x = 0.35; // windshield
  box(1.7, 0.08, 1.9, 0, 1.5, 0.65, C.orange); // roof
  box(1.6, 0.05, 1.0, 0, 0.51, 2.25, 0x2a4a8a); // stern bench
  box(0.2, 0.2, 0.2, 0, 0.55, -1.8, C.steel, 0.2); // bow cleat

  // outboard motor
  box(0.45, 0.75, 0.5, 0, 0.45, 3.1, C.leather);
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.0, 8), mat(C.steel, 0.25));
  leg.position.set(0, -0.2, 3.18);
  g.add(leg);

  return g;
}

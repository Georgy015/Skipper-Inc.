import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BoatSpec } from '../data/boats';
import { P } from '../params';
import { buildBoat } from './boatModel';

/** The boat's 3D body: a GLB hull with a turning wheel, a swinging outboard and a spinning propeller. */
export class BoatVisual {
  /** Origin = centre of mass, axes = game axes (+X right, +Y up, -Z forward). */
  readonly root = new THREE.Group();
  private wheel?: THREE.Object3D;
  private outboard?: THREE.Object3D;
  private propeller?: THREE.Object3D;
  private propAngle = 0;
  loaded = false;
  /** Invisible hull-interior volume that keeps sea water from being drawn inside the boat. */
  mask?: THREE.Mesh;

  constructor(private readonly spec: BoatSpec) {
    // placeholder until the GLB arrives (and fallback if it fails)
    const ph = buildBoat();
    ph.name = 'placeholder';
    ph.scale.setScalar(spec.lengthM / 6.2);
    this.root.add(ph);
  }

  async load(): Promise<void> {
    // Some hosts (e.g. the preview page) cannot serve .glb: the hosted build ships a base64 text copy.
    const asText = import.meta.env.VITE_MODEL_B64 === '1';
    const url = import.meta.env.BASE_URL + this.spec.model + (asText ? '.b64.txt' : '');
    try {
      const loader = new GLTFLoader();
      let gltf;
      if (asText) {
        const text = (await (await fetch(url)).text()).trim();
        const bin = atob(text);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        gltf = await loader.parseAsync(bytes.buffer, '');
      } else {
        gltf = await loader.loadAsync(url);
      }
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
      this.outboard = model.getObjectByName(this.spec.nodes.outboard) ?? undefined;
      this.propeller = model.getObjectByName(this.spec.nodes.propeller) ?? undefined;
      this.mask = buildWaterMask(model, [this.wheel, this.outboard]);
      if (this.mask) model.add(this.mask);
      this.root.remove(this.root.getObjectByName('placeholder')!);
      this.root.add(model);
      this.loaded = true;
    } catch (err) {
      console.warn('Boat model failed to load, keeping placeholder', err);
    }
  }

  update(dt: number, steer: number, rpm: number, throttle: number): void {
    if (this.wheel) this.wheel.rotation.y = -steer * 2.6; // clockwise from above = starboard
    if (this.outboard) this.outboard.rotation.y = (steer * P.maxSteerDeg * Math.PI) / 180; // thrust swings to port for a right turn
    if (this.propeller) {
      const spin = Math.abs(throttle) > 0.02 ? 12 + rpm * 70 : 3;
      this.propAngle += spin * dt * (throttle < -0.02 ? -1 : 1);
      this.propeller.rotation.x = this.propAngle;
    }
  }
}

/**
 * Depth-only mask shaped like the open hull's interior, from the floor up to just below the lowest
 * gunwale. Drawn after the boat and before the ocean, it makes the water fail the depth test inside the
 * boat, so waves never paint over the floor or benches while the sea outside stays untouched.
 */
function buildWaterMask(model: THREE.Object3D, skip: (THREE.Object3D | undefined)[]): THREE.Mesh | undefined {
  const BIN = 0.1;
  const bins = new Map<number, { w: number; rim: number }>();
  let xMin = Infinity;
  let xMax = -Infinity;
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let a: THREE.Object3D | null = m; a; a = a.parent) if (skip.includes(a)) return;
    const pos = m.geometry.getAttribute('position');
    const toModel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
      if (v.y < 0.25) continue; // only the upper hull (gunwale zone)
      const k = Math.round(v.x / BIN);
      const b = bins.get(k) ?? { w: 0, rim: -Infinity };
      const az = Math.abs(v.z);
      if (az > b.w) b.w = az;
      bins.set(k, b);
      xMin = Math.min(xMin, v.x);
      xMax = Math.max(xMax, v.x);
    }
  });
  if (bins.size < 8) return undefined;

  // gunwale height per bin: highest vertex close to the side wall
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let a: THREE.Object3D | null = m; a; a = a.parent) if (skip.includes(a)) return;
    const pos = m.geometry.getAttribute('position');
    const toModel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toModel);
      const b = bins.get(Math.round(v.x / BIN));
      if (b && Math.abs(v.z) > b.w - 0.08 && v.y > b.rim) b.rim = v.y;
    }
  });

  // Sparse vertices leave gaps in some slices, so close the outline: each slice takes the widest of
  // its neighbours (+-0.2 m). Stay within the hull proper (the transom bracket sticks out behind it).
  const kLo = Math.ceil(Math.max(xMin, -1.97) / BIN);
  const kHi = Math.floor(Math.min(xMax, 1.97) / BIN);
  const width = (k: number): number => bins.get(k)?.w ?? 0;
  const INSET = 0.05;
  const left: THREE.Vector2[] = [];
  const right: THREE.Vector2[] = [];
  let rimMin = Infinity;
  for (let k = kLo; k <= kHi; k++) {
    let w = 0;
    for (let d = -2; d <= 2; d++) w = Math.max(w, width(k + d));
    w = Math.min(0.8, Math.max(0.05, w - INSET));
    left.push(new THREE.Vector2(k * BIN, w));
    right.push(new THREE.Vector2(k * BIN, -w));
    const rim = bins.get(k)?.rim ?? -Infinity;
    if (rim > -Infinity && k * BIN > xMin + 0.3 && k * BIN < xMax - 0.3) rimMin = Math.min(rimMin, rim);
  }
  const bottom = -0.1;
  const top = Math.max(0.2, (Number.isFinite(rimMin) ? rimMin : 0.4) - 0.03);
  const outline = [...left, ...right.reverse()];
  // shape (x, -z) -> after rotateX(-90deg) the extrusion points up and shape y lands on z
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, -p.y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false }).rotateX(-Math.PI / 2);
  geo.translate(0, bottom, 0);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide }),
  );
  mesh.name = 'waterMask';
  mesh.renderOrder = 1; // after the boat (0), before the ocean (2)
  mesh.frustumCulled = false;
  return mesh;
}

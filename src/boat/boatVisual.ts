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

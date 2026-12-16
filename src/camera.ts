import * as THREE from 'three';
import { P } from './params';
import { waterHeight } from './ocean/waves';
import type { BoatPhysics } from './boat/physics';

/** Chase camera: follows the heading with lag, widens the FOV with speed, never dips below the sea. */
export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private yaw = 0; // heading we are following (rad, three.js yaw)
  private readonly target = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private shake = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(P.fovBase, aspect, 0.4, 9000);
  }

  snap(b: BoatPhysics): void {
    this.yaw = -b.heading;
    this.place(b, 0, 0, 1, 0);
  }

  update(dt: number, t: number, b: BoatPhysics, look: { yaw: number; pitch: number }): void {
    // follow the hull's heading with a lag (shortest angle)
    const hy = -b.heading;
    let d = hy - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * Math.min(1, dt * P.camLag);
    this.shake = Math.max(this.shake * Math.exp(-dt * 6), b.slam * 0.35);
    this.place(b, look.yaw, look.pitch, 1, t);

    const speed = Math.max(0, b.forwardSpeed);
    const fov = P.fovBase + speed * P.fovSpeed;
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 3);
    this.camera.updateProjectionMatrix();
  }

  private place(b: BoatPhysics, lookYaw: number, lookPitch: number, _s: number, t: number): void {
    const yaw = this.yaw + lookYaw;
    const dist = P.camDist;
    const h = P.camHeight + lookPitch * dist * 0.8;
    this.target.set(b.pos.x + Math.sin(yaw) * dist, 0, b.pos.z + Math.cos(yaw) * dist);
    const surface = waterHeight(this.target.x, this.target.z, t);
    this.target.y = Math.max(b.pos.y + h, surface + 0.9);
    this.camera.position.copy(this.target);
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
    this.look.set(b.pos.x - Math.sin(yaw) * dist * 0.6, b.pos.y + 1.0, b.pos.z - Math.cos(yaw) * dist * 0.6);
    this.camera.lookAt(this.look);
  }
}

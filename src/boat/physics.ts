import * as THREE from 'three';
import { G, P } from '../params';
import { waterHeight } from '../ocean/waves';
import { SKIPPER_13, type BoatSpec } from '../data/boats';

/**
 * Rigid-body boat with per-point buoyancy. Pitch, roll and heave are not scripted:
 * they emerge from the hull points sampling the moving water surface.
 * Local axes: +X right, +Y up, -Z forward (bow).
 */
/**
 * Skipper 13 skiff: 4.0 m x 1.6 m. Local frame origin = centre of mass, placed 0.12 m above the
 * model's origin (which sits on the resting waterline), so the hull bottom is 0.325 m below it.
 */
const MAX_IMMERSION = 1.0;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class BoatPhysics {
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  vel = new THREE.Vector3(); // world
  w = new THREE.Vector3(); // angular velocity, local frame

  // controls (smoothed, as the player sees them)
  throttle = 0; // -1..1 lever
  steer = 0; // -1..1 wheel

  // read-only metrics
  forwardSpeed = 0; // m/s along the hull
  submerged = 0; // 0..1 fraction of hull points in water
  planing = 0; // 0..1
  rpm = 0; // 0..1
  pitch = 0; // rad, bow up positive
  roll = 0; // rad, starboard down positive
  heading = 0; // rad, 0 = -Z, clockwise from above
  vertAccel = 0; // low-passed vertical acceleration, m/s^2
  comfort = 100; // 0..100
  slam = 0; // 0..1, decays; spikes when the hull hits a wave
  waterLevel = 0; // surface height below the hull centre

  private prevVy = 0;
  private readonly iv = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly tq = new THREE.Vector3();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpF = new THREE.Vector3();
  private readonly invQ = new THREE.Quaternion();
  private readonly dq = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  private hullPoints: THREE.Vector3[] = [];
  private stern = new THREE.Vector3();
  private liftPoint = new THREE.Vector3();

  constructor(spec: BoatSpec = SKIPPER_13) {
    this.setHull(spec);
    this.reset(0, 0, 0, 0);
  }

  /** Switch to another boat's hull (the tuning parameters in P are set by the caller). */
  setHull(spec: BoatSpec): void {
    const h = spec.hull;
    this.hullPoints = h.points.map(([x, z]) => new THREE.Vector3(x, h.y, z));
    this.stern.set(0, h.sternY, h.sternZ);
    this.liftPoint.set(0, h.y, h.liftZ);
  }

  reset(x: number, z: number, headingDeg: number, t: number): void {
    this.quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-headingDeg * Math.PI) / 180);
    this.pos.set(x, waterHeight(x, z, t) + 0.1, z);
    this.vel.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.throttle = 0;
    this.steer = 0;
    this.prevVy = 0;
    this.comfort = 100;
    this.slam = 0;
  }

  /** Move the throttle lever / wheel with the player's intent. */
  control(dt: number, throttleDir: number, steerTarget: number): void {
    if (throttleDir !== 0) {
      this.throttle = Math.min(1, Math.max(-0.5, this.throttle + throttleDir * P.throttleRate * dt));
    } else {
      // lever eases back to idle, so the boat slows down gradually once you let go
      const m = P.throttleReturn * dt;
      this.throttle += Math.abs(this.throttle) <= m ? -this.throttle : -Math.sign(this.throttle) * m;
    }
    const rate = steerTarget === 0 ? P.steerReturn : P.steerRate;
    const d = steerTarget - this.steer;
    const m = rate * dt;
    this.steer += Math.abs(d) <= m ? d : Math.sign(d) * m;
  }

  step(dt: number, t: number): void {
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) this.substep(h, t - dt + (i + 1) * h);
    this.updateMetrics(dt);
  }

  private substep(dt: number, t: number): void {
    const m = P.mass;
    const q = this.quat;
    this.invQ.copy(q).invert();
    const F = this.f.set(0, 0, 0); // local force
    const T = this.tq.set(0, 0, 0); // local torque

    // gravity (world -> local)
    F.add(this.tmpF.set(0, -m * G, 0).applyQuaternion(this.invQ));

    // buoyancy per hull point
    let wet = 0;
    let sternWet = 0;
    let maxImpact = 0;
    const wLocal = this.w;
    for (const lp of this.hullPoints) {
      const wp = this.tmpV.copy(lp).applyQuaternion(q).add(this.pos);
      const wh = waterHeight(wp.x, wp.z, t);
      const depth = wh - wp.y;
      if (depth <= 0) continue;
      // point velocity (world) = v + w_world x r
      const rel = this.iv.copy(lp).applyQuaternion(q);
      const wW = this.tmpF.copy(wLocal).applyQuaternion(q);
      const pvy = this.vel.y + (wW.z * rel.x - wW.x * rel.z);
      let fy = P.buoyK * Math.min(depth, MAX_IMMERSION) - P.buoyDamp * pvy;
      if (fy < 0) fy = 0;
      if (pvy < -maxImpact) maxImpact = -pvy;
      // buoyancy acts along the surface normal, so wave slopes shove the hull sideways
      const sx = (waterHeight(wp.x + 0.6, wp.z, t) - wh) / 0.6;
      const sz = (waterHeight(wp.x, wp.z + 0.6, t) - wh) / 0.6;
      const fl = this.tmpF.set(-sx * fy * P.waveSlope, fy, -sz * fy * P.waveSlope).applyQuaternion(this.invQ);
      F.add(fl);
      T.add(this.tmpV.copy(lp).cross(fl));
      wet++;
      if (lp.z > 0) sternWet++;
    }
    this.submerged = wet / this.hullPoints.length;
    const s = this.submerged;
    const sStern = sternWet / Math.max(1, this.hullPoints.filter((p) => p.z > 0).length);
    if (maxImpact > 2.5) this.slam = Math.min(1, Math.max(this.slam, (maxImpact - 2.5) / 4));

    // local velocity
    const vL = this.tmpV.copy(this.vel).applyQuaternion(this.invQ);
    const u = -vL.z; // forward speed
    this.forwardSpeed = u;
    const au = Math.abs(u);

    // hydrodynamics
    const plane = smooth(P.planeStart, P.planeFull, au) * s;
    this.planing = plane;
    const hump = Math.exp(-(((au - P.hullSpeed) / 1.6) ** 2));
    const dragMag =
      (P.dragLin * au + P.dragQuad * au * au) * (1 + P.humpGain * hump) * (1 - P.planeDragCut * plane) * s;
    F.z += dragMag * Math.sign(u);
    F.x -= (P.latDragLin * vL.x + P.latDragQuad * Math.abs(vL.x) * vL.x) * s;

    // dynamic lift while planing, applied a little ahead of the centre of mass
    const lift = m * G * P.planeLift * plane;
    T.add(this.tmpV.copy(this.liftPoint).cross(this.tmpF.set(0, lift, 0)));
    F.y += lift;

    // propeller thrust (outboard swings with the wheel)
    const delta = (this.steer * P.maxSteerDeg * Math.PI) / 180;
    const thr = this.throttle;
    const lever = thr >= 0 ? thr : thr * 0.6;
    const thrust = P.enginePower * lever * (1 - 0.35 * Math.min(1, Math.max(0, u) / 14)) * sStern;
    const tf = this.tmpF.set(-thrust * Math.sin(delta), 0, -thrust * Math.cos(delta));
    F.add(tf);
    T.add(this.tmpV.copy(this.stern).cross(tf));
    this.rpm += (Math.min(1, Math.abs(lever) * 0.8 + au / 30 + 0.12) - this.rpm) * Math.min(1, dt * 4);

    // hydrodynamic rudder / hull side force at the stern
    const rf = -P.rudderGain * this.steer * u * Math.abs(u) * s;
    F.x += rf;
    T.y += this.stern.z * rf;

    // damping and banking
    T.y -= (P.yawDamp + 900 * Math.abs(wLocal.y)) * wLocal.y * s;
    T.x -= P.angDamp * wLocal.x;
    T.z -= P.angDamp * wLocal.z;
    T.z += P.heel * wLocal.y * u * s;

    // trim: bow rises through the hump
    T.x += P.trimHump * thrust * hump * (1 - plane) * 2.2;

    // nonlinear righting: stiffens quickly beyond the soft limits so a hard turn is rough, not fatal
    this.e.setFromQuaternion(q, 'YXZ');
    const rollNow = -this.e.z;
    const pitchNow = this.e.x;
    const rOver = Math.max(0, Math.abs(rollNow) - (P.rollSoftDeg * Math.PI) / 180);
    const pOver = Math.max(0, Math.abs(pitchNow) - (P.pitchSoftDeg * Math.PI) / 180);
    T.z += Math.sign(rollNow) * P.rightingK * rOver * rOver - (rOver > 0 ? 2500 * wLocal.z : 0);
    T.x -= Math.sign(pitchNow) * P.rightingK * 1.6 * pOver * pOver + (pOver > 0 ? 4000 * wLocal.x : 0);

    // wind pushes the hull
    const wd = (P.windDir * Math.PI) / 180;
    const wForce = P.windage * P.windSpeed * P.windSpeed;
    const fw = this.tmpF.set(Math.sin(wd) * wForce, 0, -Math.cos(wd) * wForce).applyQuaternion(this.invQ);
    F.add(fw);

    // integrate linear (world)
    const aW = this.tmpV.copy(F).applyQuaternion(q).multiplyScalar(1 / m);
    this.vel.addScaledVector(aW, dt);
    this.pos.addScaledVector(this.vel, dt);

    // integrate angular (local, Euler's equations for a diagonal inertia)
    const Ix = P.inertiaPitch;
    const Iy = P.inertiaYaw;
    const Iz = P.inertiaRoll;
    const w = this.w;
    const ax = (T.x - (Iz - Iy) * w.y * w.z) / Ix;
    const ay = (T.y - (Ix - Iz) * w.z * w.x) / Iy;
    const az = (T.z - (Iy - Ix) * w.x * w.y) / Iz;
    w.x += ax * dt;
    w.y += ay * dt;
    w.z += az * dt;
    const wl = w.length();
    if (wl > 6) w.multiplyScalar(6 / wl);
    const ang = w.length() * dt;
    if (ang > 1e-9) {
      this.dq.setFromAxisAngle(this.tmpV.copy(w).normalize(), ang);
      q.multiply(this.dq).normalize();
    }

    // hard stop: whatever the sea does, the hull cannot go past these angles (no capsizing)
    this.e.setFromQuaternion(q, 'YXZ');
    const hr = (P.rollHardDeg * Math.PI) / 180;
    const hp = (P.pitchHardDeg * Math.PI) / 180;
    let clamped = false;
    if (Math.abs(this.e.z) > hr) {
      this.e.z = Math.sign(this.e.z) * hr;
      if (Math.sign(w.z) === Math.sign(this.e.z)) w.z *= -0.25;
      clamped = true;
    }
    if (Math.abs(this.e.x) > hp) {
      this.e.x = Math.sign(this.e.x) * hp;
      if (Math.sign(w.x) === Math.sign(this.e.x)) w.x *= -0.25;
      clamped = true;
    }
    if (clamped) q.setFromEuler(this.e);
  }

  private updateMetrics(dt: number): void {
    this.e.setFromQuaternion(this.quat, 'YXZ');
    this.pitch = this.e.x;
    this.roll = -this.e.z;
    this.heading = (-this.e.y + Math.PI * 2) % (Math.PI * 2);

    const ay = (this.vel.y - this.prevVy) / Math.max(dt, 1e-4);
    this.prevVy = this.vel.y;
    const k = Math.min(1, dt / 0.25);
    this.vertAccel += (ay - this.vertAccel) * k;
    this.slam = Math.max(0, this.slam - dt * 1.6);

    const stress = 7 * Math.abs(this.vertAccel) + 30 * Math.abs(this.w.z) + 18 * Math.abs(this.w.x) + 60 * this.slam;
    const target = Math.max(0, 100 - stress);
    this.comfort += (target - this.comfort) * Math.min(1, dt / (target < this.comfort ? 0.5 : 2.5));
  }
}

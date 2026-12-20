import * as THREE from 'three';

/** How the skipper is posed on a boat. Bigger boats will use 'standing'. */
export interface SkipperSeat {
  pose: 'seated' | 'standing';
  /** Seated: boat-frame position of the hips (x right, y up, z back). Standing: where the feet are. */
  hips: { x: number; y: number; z: number };
  /** How the wheel is mounted: lying flat (skiff) or standing upright facing the driver (cruiser). */
  wheelPlane?: 'flat' | 'upright';
  /** Direction he faces, as a turn from the bow (0 = bow, PI = stern). */
  yaw: number;
  /** Seated: how far in front of the hips the feet rest, and the deck height under them (boat frame). */
  footReach: number;
  feetY: number;
}

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();

/** Rotates `bone` (in world space) so that the direction bone -> child points at `target`. */
function aim(bone: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3): void {
  bone.updateWorldMatrix(true, true);
  bone.getWorldPosition(v1);
  child.getWorldPosition(v2);
  v2.sub(v1).normalize();
  v3.copy(target).sub(v1).normalize();
  q1.setFromUnitVectors(v2, v3); // world-space delta
  bone.getWorldQuaternion(q2);
  q2.premultiply(q1);
  const parent = bone.parent;
  if (parent) {
    const pq = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    q2.premultiply(pq);
  }
  bone.quaternion.copy(q2);
  bone.updateWorldMatrix(false, true);
}

const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const dir = new THREE.Vector3();
const side = new THREE.Vector3();
const mid = new THREE.Vector3();

/** Two-bone IK (arm or leg): root -> mid -> end reaches `target`, the middle joint bends towards `pole`. */
function twoBone(root: THREE.Object3D, midBone: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3): void {
  root.updateWorldMatrix(true, true);
  root.getWorldPosition(A);
  midBone.getWorldPosition(B);
  end.getWorldPosition(C);
  const l1 = A.distanceTo(B);
  const l2 = B.distanceTo(C);
  dir.copy(target).sub(A);
  const d = THREE.MathUtils.clamp(dir.length(), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.005);
  dir.normalize();
  // distance along the root->target line to the elbow, and its height off that line
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  side.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize(); // pole made perpendicular to the line
  mid.copy(A).addScaledVector(dir, a).addScaledVector(side, h);
  aim(root, midBone, mid);
  // the end joint reaches the target (hand/ankle); keep the bone length
  aim(midBone, end, v3.copy(A).addScaledVector(dir, d));
}

/** Procedural pose for the skipper: seated at the helm with hands on the wheel, leaning gently into turns. */
export class SkipperRig {
  private readonly bone = new Map<string, THREE.Object3D>();
  private readonly base = new Map<string, THREE.Quaternion>();
  private lean = 0;
  /** Wheel grip points in the wheel's own frame, set once at rest. */
  private grip: { l: THREE.Vector3; r: THREE.Vector3 } | null = null;

  constructor(
    model: THREE.Object3D,
    private readonly boatRoot: THREE.Object3D,
    private readonly seat: SkipperSeat,
    private readonly wheel?: THREE.Object3D,
  ) {
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bone.set(o.name, o);
        this.base.set(o.name, o.quaternion.clone());
      }
    });
    if (wheel) this.setupGrips(wheel);
  }

  private setupGrips(wheel: THREE.Object3D): void {
    this.boatRoot.updateWorldMatrix(true, true);
    const c = wheel.getWorldPosition(new THREE.Vector3());
    const q = this.boatRoot.getWorldQuaternion(new THREE.Quaternion());
    const upright = this.seat.wheelPlane === 'upright';
    // hand positions are wrist positions, a little outside the rim so the palm lands on it
    const flat = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return new THREE.Vector3(Math.sin(a) * 0.2, -0.02, Math.cos(a) * 0.2);
    };
    // upright wheel: angle measured in the wheel's own plane, 0 = three o'clock (starboard), 90 = twelve
    const face = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return new THREE.Vector3(Math.cos(a) * 0.23, Math.sin(a) * 0.23 - 0.03, 0.08);
    };
    const pt = (off: THREE.Vector3) => wheel.worldToLocal(c.clone().add(off.applyQuaternion(q)));
    this.grip = upright ? { l: pt(face(150)), r: pt(face(30)) } : { l: pt(flat(-62)), r: pt(flat(38)) };
  }

  /** Call every frame after the animation mixer. `steer` is -1..1 (+ = right turn), `speed01` 0..1. */
  update(dt: number, steer: number, speed01: number): void {
    const b = this.bone;
    const hips = b.get('Hips');
    if (!hips) return;
    this.boatRoot.updateWorldMatrix(true, true);

    // smooth, gentle lean into the turn (about 6 degrees at most), stronger when moving
    const target = steer * (0.25 + 0.75 * speed01);
    this.lean += (target - this.lean) * Math.min(1, dt * 3);
    const leanRad = this.lean * THREE.MathUtils.degToRad(6);

    {
      // upper body: lean forward a touch and roll into the turn, spread over the spine
      const forward = [['Spine', 0.04], ['Chest', 0.06], ['UpperChest', 0.05]] as const;
      for (const [n, f] of forward) {
        const s = b.get(n);
        if (!s) continue;
        s.quaternion.copy(this.base.get(n)!).multiply(q1.setFromEuler(new THREE.Euler(f, 0, 0))).multiply(q2.setFromEuler(new THREE.Euler(0, 0, leanRad / 3)));
      }
      const neck = b.get('Neck');
      if (neck) neck.quaternion.copy(this.base.get('Neck')!).multiply(q1.setFromEuler(new THREE.Euler(-0.1, 0, -leanRad * 0.4)));
      this.boatRoot.updateWorldMatrix(true, true);
      this.poseLegs();
      this.poseArms();
    }
  }

  private toWorld(x: number, y: number, z: number): THREE.Vector3 {
    return this.boatRoot.localToWorld(new THREE.Vector3(x, y, z));
  }

  /** Boat-frame point `fwd` metres in front of and `right` metres to the right of the hips, at height y. */
  private seatPoint(fwd: number, right: number, y: number): THREE.Vector3 {
    const { hips, yaw } = this.seat;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    return this.toWorld(hips.x + fx * fwd - fz * right, y, hips.z + fz * fwd + fx * right);
  }

  private poseLegs(): void {
    const b = this.bone;
    const s = this.seat;
    for (const [side, dx] of [['L', -0.14], ['R', 0.14]] as const) {
      const thigh = b.get(`Thigh${side}`);
      const shin = b.get(`Shin${side}`);
      const foot = b.get(`Foot${side}`);
      if (!thigh || !shin || !foot) continue;
      const target = this.seatPoint(s.footReach, dx * 1.2, s.feetY);
      const pole = this.seatPoint(1, dx * 2.4, s.hips.y + 0.5).sub(this.seatPoint(0, 0, s.hips.y - 0.4));
      twoBone(thigh, shin, foot, target, pole);
    }
  }

  private poseArms(): void {
    const b = this.bone;
    for (const side of ['L', 'R'] as const) {
      const arm = b.get(`Arm${side}`);
      const fore = b.get(`Forearm${side}`);
      const hand = b.get(`Hand${side}`);
      if (!arm || !fore || !hand) continue;
      let target: THREE.Vector3;
      if (this.wheel && this.grip) {
        target = this.wheel.localToWorld((side === 'L' ? this.grip.l : this.grip.r).clone());
      } else {
        // no wheel: hands rest on the knees
        target = this.seatPoint(0.36, side === 'L' ? -0.17 : 0.17, this.seat.hips.y + 0.12);
      }
      // elbows drop and go outwards
      const pole = this.seatPoint(-0.5, side === 'L' ? -1 : 1, this.seat.hips.y - 0.6).sub(this.seatPoint(0, 0, this.seat.hips.y)); // elbows out and down, relative to where he faces
      twoBone(arm, fore, hand, target, pole);
    }
  }
}

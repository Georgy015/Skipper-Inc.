import * as THREE from 'three';
import { waterHeight } from '../ocean/waves';

const MAX = 900;

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * (300.0 / -mv.z);
  vAlpha = aAlpha;
}
`;
const FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.55;   // soft foam puff
  if (a < 0.02) discard;
  gl_FragColor = vec4(0.9, 0.95, 0.97, a);
  #include <colorspace_fragment>
}
`;

/** Foam wake that lies on the water plus spray droplets that fly ballistically. */
export class Wake {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly size = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly age = new Float32Array(MAX).fill(99);
  private readonly life = new Float32Array(MAX).fill(1);
  private readonly kind = new Uint8Array(MAX); // 0 foam, 1 spray
  private readonly baseSize = new Float32Array(MAX);
  private head = 0;
  private acc = 0;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, kind: number): void {
    const i = this.head;
    this.head = (this.head + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.age[i] = 0;
    this.kind[i] = kind;
  }

  /**
   * @param boat world position, forward unit vector (xz) and right unit vector (xz)
   */
  update(dt: number, t: number, boat: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3, speed: number, planing: number, slam: number): void {
    // emit
    if (speed > 1.5) {
      this.acc += dt * (14 + speed * 4);
      while (this.acc > 1) {
        this.acc -= 1;
        const side = Math.random() < 0.5 ? -1 : 1;
        const back = 2.0 + Math.random() * 0.5;
        const x = boat.x - fwd.x * back + right.x * (side * (0.2 + Math.random() * 0.5));
        const z = boat.z - fwd.z * back + right.z * (side * (0.2 + Math.random() * 0.5));
        this.spawn(x, 0, z, 0, 0, 0, 1.0 + Math.random() * 0.8 + speed * 0.04, 3.2 + Math.random() * 1.8, 0);
        // bow wave spreading sideways
        if (Math.random() < 0.6) {
          const bx = boat.x + fwd.x * 1.8 + right.x * side * 0.6;
          const bz = boat.z + fwd.z * 1.8 + right.z * side * 0.6;
          this.spawn(bx, 0, bz, right.x * side * 0.6, 0, right.z * side * 0.6, 0.7 + speed * 0.03, 1.6, 0);
        }
      }
    }
    // spray on slams and when ploughing fast through chop
    const sprayRate = slam * 160 + planing * speed * 1.2;
    const n = Math.floor(sprayRate * dt + Math.random());
    for (let k = 0; k < n; k++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const bx = boat.x + fwd.x * 1.5 + right.x * side * 0.7;
      const bz = boat.z + fwd.z * 1.5 + right.z * side * 0.7;
      const by = waterHeight(bx, bz, t) + 0.2;
      const out = 1.5 + Math.random() * 2.5;
      this.spawn(bx, by, bz, right.x * side * out + fwd.x * speed * 0.4, 2 + Math.random() * 3.5, right.z * side * out + fwd.z * speed * 0.4, 0.28 + Math.random() * 0.2, 0.7 + Math.random() * 0.5, 1);
    }

    // integrate
    for (let i = 0; i < MAX; i++) {
      const a = (this.age[i] += dt);
      const life = this.life[i];
      if (a >= life) {
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      const f = a / life;
      const i3 = i * 3;
      if (this.kind[i] === 0) {
        this.pos[i3] += this.vel[i3] * dt;
        this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
        this.pos[i3 + 1] = waterHeight(this.pos[i3], this.pos[i3 + 2], t) + 0.3;
        this.size[i] = this.baseSize[i] * (0.6 + f * 1.6);
        this.alpha[i] = Math.min(1, f * 8) * (1 - f) * 0.85;
      } else {
        this.vel[i3 + 1] -= 9.81 * dt;
        this.pos[i3] += this.vel[i3] * dt;
        this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
        this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
        this.size[i] = this.baseSize[i];
        this.alpha[i] = 1 - f * f;
      }
    }
    const geo = this.points.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}

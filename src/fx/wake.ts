import * as THREE from 'three';
import { waterHeight } from '../ocean/waves';

const MAX = 4800;

const FOAM = 0; // lies on the water: wake, bow wave, hull foam
const SPRAY = 1; // flying droplets
const MIST = 2; // soft airborne haze

const VERT = /* glsl */ `
uniform float uScale;            // pixels per metre at 1 m distance
attribute float aSize;
attribute float aAlpha;
attribute float aSeed;
attribute float aKind;
varying float vAlpha;
varying float vSeed;
varying float vKind;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.1), 0.0, 220.0);
  vAlpha = aAlpha;
  vSeed = aSeed;
  vKind = aKind;
}
`;

const FRAG = /* glsl */ `
uniform vec3 uLight;
varying float vAlpha;
varying float vSeed;
varying float vKind;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 c = (gl_PointCoord - 0.5) * 2.0;           // -1..1 across the sprite
  float s = vSeed * 6.2831;
  c = mat2(cos(s), -sin(s), sin(s), cos(s)) * c;  // every puff is rotated differently
  float d = length(c);
  if (d >= 1.0) discard;                           // circle, never a square

  float a;
  vec3 col = vec3(0.95, 0.98, 1.0);
  if (vKind < 0.5) {
    // lacy sea foam: ragged edge plus holes (smoothstep edges always ascending)
    float n = vn(c * 3.2 + vSeed * 40.0) * 0.6 + vn(c * 7.5 + vSeed * 17.0) * 0.4;
    float edge = 1.0 - smoothstep(0.35, 1.0, d + (n - 0.5) * 0.9);
    float lace = smoothstep(0.28, 0.5, n + 0.45 * (1.0 - d));
    a = edge * lace;
    col *= 0.88 + 0.12 * n;
  } else if (vKind < 1.5) {
    // droplet: small bright core, soft rim
    a = 1.0 - smoothstep(0.15, 1.0, d);
    col = vec3(1.0);
  } else {
    // airborne mist: very soft, quadratic falloff
    float f = 1.0 - d;
    a = f * f * (0.55 + 0.45 * vn(c * 2.5 + vSeed * 30.0));
  }
  gl_FragColor = vec4(col * uLight, a * vAlpha);
  if (gl_FragColor.a < 0.01) discard;
  #include <colorspace_fragment>
}
`;

export interface HullDims {
  halfLength: number;
  halfBeam: number;
  sternZ: number; // propeller distance behind the centre of mass
}

export interface WakeState {
  dt: number;
  t: number;
  pos: THREE.Vector3;
  fwd: THREE.Vector3; // unit, xz
  right: THREE.Vector3; // unit, xz
  speed: number; // m/s, absolute forward speed
  planing: number;
  slam: number; // 0..1
  throttle: number;
  sea: number; // wave size, m
}

/** Per-boat counters, so several boats can leave a wake in the same particle pool. */
export class WakeEmitter {
  trail = 0;
  bow = 0;
  hullFoam = 0;
  prop = 0;
  sprayAcc = 0;
  mistAcc = 0;
  readonly last = new THREE.Vector3();
  haveLast = false;
}

/**
 * Splash effects: lace foam lying on the water (propeller wash, wake, bow wave, hull foam),
 * ballistic spray droplets and soft mist. Strength follows speed, throttle, sea state and slams.
 */
export class Wake {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly size = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly seed = new Float32Array(MAX);
  private readonly kind = new Float32Array(MAX);
  private readonly age = new Float32Array(MAX).fill(99);
  private readonly life = new Float32Array(MAX).fill(1);
  private readonly baseSize = new Float32Array(MAX);
  private readonly peak = new Float32Array(MAX);
  private head = 0;
  private readonly main = new WakeEmitter();
  private readonly p = new THREE.Vector3();

  private hull: HullDims;

  setHull(h: HullDims): void {
    this.hull = h;
  }

  constructor(hull: HullDims) {
    this.hull = hull;
    const geo = new THREE.BufferGeometry();
    const dyn = (arr: Float32Array, n: number) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', dyn(this.pos, 3));
    geo.setAttribute('aSize', dyn(this.size, 1));
    geo.setAttribute('aAlpha', dyn(this.alpha, 1));
    geo.setAttribute('aSeed', dyn(this.seed, 1));
    geo.setAttribute('aKind', dyn(this.kind, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 500 }, uLight: { value: new THREE.Vector3(1, 1, 1) } },
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /** Pixels-per-metre scale so sprite sizes are in world metres. */
  setView(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const h = renderer.domElement.height;
    this.material.uniforms.uScale.value = 0.5 * h * camera.projectionMatrix.elements[5];
  }

  /** Dim the splashes under overcast skies. */
  setLight(sunK: number, over: number): void {
    const b = 0.78 + 0.22 * sunK - 0.08 * over;
    (this.material.uniforms.uLight.value as THREE.Vector3).set(b, b, b * 1.02);
  }

  private spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, alpha: number): void {
    const i = this.head;
    this.head = (this.head + 1) % MAX;
    const i3 = i * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.baseSize[i] = size;
    this.life[i] = life;
    this.peak[i] = alpha;
    this.age[i] = 0;
    this.kind[i] = kind;
    this.seed[i] = Math.random();
  }

  /** Player boat: emit its splashes and advance every particle. */
  update(s: WakeState): void {
    this.emit(this.main, s, this.hull, 1);
    this.integrate(s.dt, s.t);
  }

  /** Spawn the splashes of one boat. `density` thins the foam for background boats. Call before `update`. */
  emit(e: WakeEmitter, s: WakeState, H: HullDims, density: number): void {
    const { dt, t, pos, fwd, right, speed } = s;
    const R = Math.random;
    const p = this.p;
    // world point at (along, across) metres from the centre of mass; along>0 = bow
    const at = (along: number, across: number): THREE.Vector3 =>
      p.set(pos.x + fwd.x * along + right.x * across, 0, pos.z + fwd.z * along + right.z * across);
    const surf = (x: number, z: number) => waterHeight(x, z, t) + 0.1;

    // distance travelled this frame, so trails stay continuous at any frame rate
    if (!e.haveLast) {
      e.last.copy(pos);
      e.haveLast = true;
    }
    const dist = Math.min(4, Math.hypot(pos.x - e.last.x, pos.z - e.last.z));
    e.last.copy(pos);
    const moving = speed > 0.4;

    // --- propeller wash: bubbly white boil right behind the engine, strongest under power
    if (s.throttle > 0.04) {
      e.prop += dt * (18 + 70 * s.throttle) * density;
      while (e.prop >= 1) {
        e.prop -= 1;
        at(-H.sternZ - 0.15 - R() * 0.5, (R() - 0.5) * 0.4);
        this.spawn(FOAM, p.x, surf(p.x, p.z), p.z, (R() - 0.5) * 0.3, 0, (R() - 0.5) * 0.3, 0.25 + R() * 0.35 + s.throttle * 0.2, 1.8 + R() * 1.6, 0.55 + 0.4 * s.throttle);
      }
    }

    if (moving) {
      // --- wake: two diverging foam trails from the stern quarters, widening and fading with age
      e.trail += dist * (2.2 + speed * 0.35) * density;
      while (e.trail >= 1) {
        e.trail -= 1;
        const side = R() < 0.5 ? -1 : 1;
        at(-H.halfLength * 0.8, side * (H.halfBeam * 0.85));
        this.spawn(FOAM, p.x, surf(p.x, p.z), p.z, right.x * side * (0.25 + R() * 0.35), 0, right.z * side * (0.25 + R() * 0.35), 0.35 + R() * 0.5 + speed * 0.04, 3.5 + R() * 2.5, 0.5 + R() * 0.3);
        if (R() < 0.6) {
          at(-H.halfLength - 0.4 - R() * 0.6, (R() - 0.5) * 0.7); // centre churn
          this.spawn(FOAM, p.x, surf(p.x, p.z), p.z, 0, 0, 0, 0.45 + R() * 0.5, 3 + R() * 2, 0.55);
        }
      }

      // --- hull-side foam: a thin bright line where the hull meets the water
      e.hullFoam += dist * (4 + speed) * density;
      while (e.hullFoam >= 1) {
        e.hullFoam -= 1;
        const side = R() < 0.5 ? -1 : 1;
        at(-H.halfLength * 0.6 + R() * H.halfLength * 1.3, side * (H.halfBeam + 0.03));
        this.spawn(FOAM, p.x, surf(p.x, p.z), p.z, right.x * side * 0.2, 0, right.z * side * 0.2, 0.18 + R() * 0.22, 0.9 + R() * 0.8, 0.55);
      }

      // --- bow wave: a rolling sheet of foam peeling away from both sides of the stem
      const bowK = Math.min(1, (speed * speed) / 40);
      e.bow += dt * (10 + 90 * bowK) * density;
      while (e.bow >= 1) {
        e.bow -= 1;
        const side = R() < 0.5 ? -1 : 1;
        at(H.halfLength * (0.55 + R() * 0.4), side * (0.12 + (1 - R() * R()) * H.halfBeam * 0.7));
        const out = 0.7 + R() * 1.1 + speed * 0.12;
        this.spawn(FOAM, p.x, surf(p.x, p.z), p.z, right.x * side * out + fwd.x * speed * 0.35, 0, right.z * side * out + fwd.z * speed * 0.35, 0.3 + R() * 0.45 + bowK * 0.3, 1.1 + R() * 0.9, 0.5 + 0.4 * bowK);
      }
    }

    // --- spray: droplets off the bow, much more when the hull slams into a wave
    const chop = Math.min(1.6, 0.4 + s.sea * 0.9);
    const sprayRate = (moving ? speed * speed * 0.9 * 0.75 * chop : 0) + s.slam * 420 * 0.75;
    e.sprayAcc += dt * sprayRate * density;
    while (e.sprayAcc >= 1) {
      e.sprayAcc -= 1;
      const side = R() < 0.5 ? -1 : 1;
      at(H.halfLength * (0.5 + R() * 0.45), side * (0.1 + R() * H.halfBeam * 0.8));
      const out = (1.0 + R() * 2.4) * (0.7 + s.slam);
      const up = (1.6 + R() * 3.2) * (0.7 + s.slam * 1.2);
      this.spawn(SPRAY, p.x, surf(p.x, p.z) + 0.05, p.z, right.x * side * out + fwd.x * speed * 0.5, up, right.z * side * out + fwd.z * speed * 0.5, 0.05 + R() * 0.09, 0.5 + R() * 0.7, 0.7 + R() * 0.3);
    }
    // mist: a hazy plume rising off the stem
    const mistRate = (moving ? speed * speed * 0.12 * 0.75 * chop : 0) + s.slam * 90 * 0.75;
    e.mistAcc += dt * mistRate * density;
    while (e.mistAcc >= 1) {
      e.mistAcc -= 1;
      const side = R() < 0.5 ? -1 : 1;
      at(H.halfLength * (0.6 + R() * 0.35), side * (0.2 + R() * 0.7));
      this.spawn(MIST, p.x, surf(p.x, p.z) + 0.2, p.z, right.x * side * (0.4 + R() * 0.8) + fwd.x * speed * 0.4, 0.5 + R() * 1.0, right.z * side * (0.4 + R() * 0.8) + fwd.z * speed * 0.4, 0.6 + R() * 0.8, 0.9 + R() * 0.9, 0.12 + 0.1 * s.slam);
    }
  }

  /** Move, fade and recycle every particle (once per frame). */
  integrate(dt: number, t: number): void {
    const surf = (x: number, z: number) => waterHeight(x, z, t) + 0.1;
    // --- integrate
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
      const k = this.kind[i];
      if (k === FOAM) {
        // drift apart and slow down; follow the water surface; swell then thin out
        const damp = Math.exp(-dt * 0.9);
        this.vel[i3] *= damp;
        this.vel[i3 + 2] *= damp;
        this.pos[i3] += this.vel[i3] * dt;
        this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
        this.pos[i3 + 1] = surf(this.pos[i3], this.pos[i3 + 2]);
        this.size[i] = this.baseSize[i] * (0.7 + f * 1.5);
        this.alpha[i] = this.peak[i] * Math.min(1, f * 10) * (1 - f) * (1 - f * 0.4);
      } else if (k === SPRAY) {
        this.vel[i3 + 1] -= 9.81 * dt;
        const drag = Math.exp(-dt * 0.5);
        this.vel[i3] *= drag;
        this.vel[i3 + 2] *= drag;
        this.pos[i3] += this.vel[i3] * dt;
        this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
        this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
        const wl = waterHeight(this.pos[i3], this.pos[i3 + 2], t);
        if (this.pos[i3 + 1] < wl && this.vel[i3 + 1] < 0) this.age[i] = life; // falls back into the sea
        this.size[i] = this.baseSize[i];
        this.alpha[i] = this.peak[i] * (1 - f * f);
      } else {
        this.vel[i3 + 1] += 0.4 * dt; // mist drifts upward and slows
        const drag = Math.exp(-dt * 1.4);
        this.vel[i3] *= drag;
        this.vel[i3 + 2] *= drag;
        this.pos[i3] += this.vel[i3] * dt;
        this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
        this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
        this.size[i] = this.baseSize[i] * (0.8 + f * 1.8);
        this.alpha[i] = this.peak[i] * Math.sin(Math.min(1, f) * Math.PI);
      }
    }

    const geo = this.points.geometry;
    for (const name of ['position', 'aSize', 'aAlpha', 'aSeed', 'aKind']) {
      (geo.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    }
  }
}

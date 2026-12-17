import * as THREE from 'three';
import { ATMOSPHERE_GLSL } from '../atmosphere';
import type { HullProfile } from '../boat/boatVisual';
import { SUN_DIR } from '../palette';
import { NUM_WAVES, waves } from './waves';

const VERT = /* glsl */ `
#define NW ${NUM_WAVES}
uniform float uTime;
uniform vec3 uCenter;
uniform vec4 uW[NW];   // dir.x, dir.z, k, amp
uniform vec2 uP[NW];   // omega, q
uniform float uFadeStart;
uniform float uFadeEnd;
varying vec3 vWorld;
varying vec2 vP0;
varying float vDist;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p0 = wp.xz;
  float dist = length(p0 - uCenter.xz);
  float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dist);
  vec3 d = vec3(0.0);
  for (int i = 0; i < NW; i++) {
    float th = uW[i].z * dot(uW[i].xy, p0) - uP[i].x * uTime;
    float qa = uP[i].y * uW[i].w * fade;
    d.x += qa * uW[i].x * cos(th);
    d.z += qa * uW[i].y * cos(th);
    d.y += uW[i].w * fade * sin(th);
  }
  vec3 world = vec3(p0.x + d.x, d.y, p0.y + d.z);
  vWorld = world;
  vP0 = p0;
  vDist = dist;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const FRAG = /* glsl */ `
#define NW ${NUM_WAVES}
uniform float uTime;
uniform vec3 uCenter;
uniform vec4 uW[NW];
uniform vec2 uP[NW];
uniform vec3 uSunDir;
uniform samplerCube uEnv;
uniform float uSunK;
uniform float uOver;
uniform float uRipple;
uniform float uFog;
uniform mat4 uHullInv;
uniform float uHullW[48];
uniform vec3 uHullZ;     // z0, dz, enabled
uniform sampler2D uBed;  // R = terrain height (m), G = bed type
uniform vec4 uBedBox;    // x0, z0, 1/width, 1/height
varying vec3 vWorld;
varying vec2 vP0;
varying float vDist;
${ATMOSPHERE_GLSL}

// small wind ripples: gradient of two scrolling noise layers
float rip(vec2 p) { return anoise(p) * 0.6 + anoise(p * 2.3 + 7.1) * 0.3 + anoise(p * 5.1 + 3.3) * 0.1; }
vec2 ripGrad(vec2 p) {
  float e = 0.06;
  return vec2(rip(p + vec2(e, 0.0)) - rip(p - vec2(e, 0.0)), rip(p + vec2(0.0, e)) - rip(p - vec2(0.0, e))) / (2.0 * e);
}

void main() {
  // water never shows inside the boat: drop pixels whose position lies within the hull footprint
  if (uHullZ.z > 0.5) {
    vec3 lp = (uHullInv * vec4(vWorld, 1.0)).xyz;
    float f = (lp.z - uHullZ.x) / uHullZ.y;
    // only water above the floor (boat-local y ~ -0.05) is inside the boat; water under the hull stays
    if (f >= 0.0 && f <= 47.0 && lp.y > -0.06 && lp.y < 2.5) {
      int i = int(f);
      float w = mix(uHullW[i], uHullW[min(i + 1, 47)], fract(f));
      if (abs(lp.x) < w) discard;
    }
  }
  // analytic Gerstner normal and fold (Jacobian) from the same wave set as the vertex stage
  float detail = 1.0 - 0.85 * smoothstep(300.0, 2200.0, vDist);
  vec3 n = vec3(0.0, 1.0, 0.0);
  float jxx = 0.0, jzz = 0.0, jxz = 0.0, h = 0.0, ampSum = 0.0;
  for (int i = 0; i < NW; i++) {
    float th = uW[i].z * dot(uW[i].xy, vP0) - uP[i].x * uTime;
    float s = sin(th), c = cos(th);
    float wa = uW[i].z * uW[i].w * detail;
    n.x -= uW[i].x * wa * c;
    n.z -= uW[i].y * wa * c;
    n.y -= uP[i].y * wa * s;
    float qs = uP[i].y * wa * s;
    jxx += qs * uW[i].x * uW[i].x;
    jzz += qs * uW[i].y * uW[i].y;
    jxz += qs * uW[i].x * uW[i].y;
    h += uW[i].w * s;
    ampSum += uW[i].w;
  }
  float jac = (1.0 - jxx) * (1.0 - jzz) - jxz * jxz;

  // wind ripples ride on top of the swell and fade with distance
  float rf = (1.0 - smoothstep(40.0, 420.0, vDist)) * uRipple;
  vec2 g = ripGrad(vP0 * 0.9 + vec2(uTime * 0.55, uTime * 0.25)) + ripGrad(vP0 * 1.7 - vec2(uTime * 0.3, -uTime * 0.45));
  n = normalize(n + vec3(g.x, 0.0, g.y) * 0.10 * rf);

  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(uSunDir);
  float ndv = clamp(dot(n, V), 0.001, 1.0);
  float hn = ampSum > 0.001 ? h / ampSum : 0.0;

  // reflection of the actual sky (clouds, sun glow) with Schlick Fresnel
  vec3 R = reflect(-V, n);
  R.y = abs(R.y);
  vec3 refl = textureCube(uEnv, R).rgb;
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  // water body: deep absorption, turquoise scattering lit from above, brighter on crests
  float crest = smoothstep(-0.5, 1.0, hn);
  vec3 skyAmb = textureCube(uEnv, vec3(0.0, 1.0, 0.0)).rgb;
  float diff = max(dot(n, L), 0.0) * uSunK;
  vec3 deep = vec3(0.004, 0.034, 0.075);
  vec3 scat = vec3(0.02, 0.27, 0.36);
  vec3 body = mix(deep, scat, 0.30 + 0.6 * crest) * (0.50 + 0.9 * diff) + deep * skyAmb * 1.5;
  float sss = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 4.0) * crest * uSunK;   // light through thin crests
  body += vec3(0.04, 0.42, 0.36) * sss * 0.55;

  // sea floor: shallow water lets the sand, seagrass and coral show through, tinted turquoise
  vec2 hb = texture2D(uBed, (vP0 - uBedBox.xy) * uBedBox.zw).rg;
  float depth = -hb.x;
  float dpt = max(depth, 0.0);
  float shallowK = 1.0 - smoothstep(5.0, 22.0, dpt);
  if (shallowK > 0.002) {
    vec3 T = exp(-dpt * vec3(0.52, 0.15, 0.10));
    float vr = anoise(vP0 * 0.35) * 0.5 + anoise(vP0 * 1.7) * 0.5;
    vec3 sand = vec3(0.80, 0.72, 0.52) * (0.85 + 0.3 * vr);
    vec3 grass = vec3(0.10, 0.17, 0.07) * (0.8 + 0.5 * vr);
    vec3 coral = vec3(0.17, 0.14, 0.11) * (0.7 + 0.8 * vr) + vec3(0.09, 0.05, 0.02) * smoothstep(0.55, 0.8, vr);
    vec3 albedo = mix(sand, grass, smoothstep(0.2, 0.5, hb.y));
    albedo = mix(albedo, coral, smoothstep(0.6, 0.9, hb.y));
    float cs = anoise(vP0 * 0.9 + uTime * vec2(0.3, 0.2)) * anoise(vP0 * 1.3 - uTime * vec2(0.2, -0.3));
    float caus = 0.75 + 2.2 * cs * cs * (1.0 - smoothstep(1.0, 7.0, dpt));
    vec3 irr = skyAmb * 0.35 + vec3(1.0, 0.95, 0.85) * uSunK * max(L.y, 0.2) * caus;
    vec3 floorCol = albedo * irr * T;
    body = mix(body, floorCol + body * (1.0 - T), shallowK);
  }

  // sun glitter: GGX highlight
  vec3 H = normalize(L + V);
  float ndh = max(dot(n, H), 0.0);
  float a = 0.07 + 0.10 * smoothstep(0.0, 1.0, vDist / 1500.0);
  float a2 = a * a;
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * dd * dd);
  float ndl = max(dot(n, L), 0.0);
  vec3 spec = vec3(1.0, 0.88, 0.66) * D * (0.04 + 0.96 * pow(1.0 - max(dot(H, V), 0.0), 5.0)) * ndl * uSunK * 0.55;

  vec3 col = body * (1.0 - fres) + refl * fres + spec;

  // foam: folded crests broken up by noise, soft-edged and lit (never flat white)
  float nz = anoise(vP0 * 0.45 + vec2(uTime * 0.2, -uTime * 0.14));
  float nz2 = anoise(vP0 * 1.9 - vec2(uTime * 0.16, uTime * 0.08));
  float nz3 = anoise(vP0 * 5.0 + uTime * 0.1);
  float foamV = (0.86 - jac) * 4.2 + (nz - 0.5) * 0.7 + (nz2 - 0.5) * 0.45;
  float foam = smoothstep(0.30, 0.85, foamV) * (0.55 + 0.45 * nz3) * (1.0 - smoothstep(450.0, 1800.0, vDist));
  vec3 foamCol = vec3(0.86, 0.91, 0.93) * (0.22 + 0.55 * diff + 0.55 * dot(skyAmb, vec3(0.33)));
  // surf: waves break where the sea floor rises: a thin line on beaches, a white crest on reefs
  float shore = 1.0 - smoothstep(0.06, 1.0, depth);
  float reefK = smoothstep(0.55, 0.8, hb.y) * (1.0 - smoothstep(0.2, 1.7, depth));
  if (shore > 0.002 || reefK > 0.002) {
    float swell = clamp(ampSum * 1.1, 0.3, 1.0);
    float band = 0.5 + 0.5 * sin(depth * 4.2 - uTime * 1.5 + (nz - 0.5) * 9.0);
    band = smoothstep(0.55, 0.95, band);
    float lace = smoothstep(0.3, 0.62, nz2 + 0.25 * nz3);
    float surf = shore * (0.08 + 0.92 * band) * lace * swell;
    surf += reefK * (0.45 + 0.55 * band) * (0.35 + 0.65 * lace) * (0.5 + 0.5 * swell);
    surf += (1.0 - smoothstep(-0.3, 0.3, depth)) * (0.55 + 0.45 * nz3);
    foam = max(foam, surf * (1.0 - smoothstep(900.0, 3000.0, vDist)));
  }
  col = mix(col, foamCol, clamp(foam, 0.0, 0.92));

  // aerial perspective: fade into the real sky colour at the horizon
  vec3 hz = normalize(vec3(-V.x, 0.0, -V.z));
  vec3 haze = skyBase(vec3(hz.x, 0.03, hz.z), L, uSunK, uOver);
  col = mix(col, haze, clamp(1.0 - exp(-vDist * uFog), 0.0, 1.0));

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export class Ocean {
  readonly material: THREE.ShaderMaterial;
  private readonly near: THREE.Mesh;
  private readonly far: THREE.Mesh;
  private readonly cell: number;
  readonly group = new THREE.Group();

  constructor() {
    const uW: THREE.Vector4[] = [];
    const uP: THREE.Vector2[] = [];
    for (let i = 0; i < NUM_WAVES; i++) {
      uW.push(new THREE.Vector4());
      uP.push(new THREE.Vector2());
    }
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uW: { value: uW },
        uP: { value: uP },
        uFadeStart: { value: 95 },
        uFadeEnd: { value: 135 },
        uSunDir: { value: new THREE.Vector3(...SUN_DIR).normalize() },
        uEnv: { value: null as THREE.Texture | null },
        uSunK: { value: 1 },
        uOver: { value: 0 },
        uRipple: { value: 0.6 },
        uFog: { value: 0.00032 },
        uHullInv: { value: new THREE.Matrix4() },
        uHullW: { value: new Float32Array(48) },
        uHullZ: { value: new THREE.Vector3(0, 1, 0) },
        uBed: { value: null as THREE.Texture | null },
        uBedBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      },
    });

    const size = 300;
    const segs = 300;
    this.cell = size / segs;
    const g = new THREE.PlaneGeometry(size, size, segs, segs).rotateX(-Math.PI / 2);
    this.near = new THREE.Mesh(g, this.material);
    this.near.frustumCulled = false;
    const ring = new THREE.RingGeometry(130, 7000, 96, 28).rotateX(-Math.PI / 2);
    this.far = new THREE.Mesh(ring, this.material);
    this.far.frustumCulled = false;
    this.group.add(this.near, this.far);
    this.syncWaves();
  }

  /** Sea-floor height map (see game/terrain.ts): drives shallow-water colour and surf. */
  setBed(tex: THREE.Texture, x0: number, z0: number, x1: number, z1: number): void {
    const u = this.material.uniforms;
    u.uBed.value = tex;
    (u.uBedBox.value as THREE.Vector4).set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0));
  }

  /** Copy the current wave set into the shader (call when sea-state sliders change). */
  syncWaves(): void {
    const uW = this.material.uniforms.uW.value as THREE.Vector4[];
    const uP = this.material.uniforms.uP.value as THREE.Vector2[];
    for (let i = 0; i < NUM_WAVES; i++) {
      uW[i].set(waves.dirX[i], waves.dirZ[i], waves.k[i], waves.amp[i]);
      uP[i].set(waves.omega[i], waves.q[i]);
    }
  }

  setSky(env: THREE.Texture, sunK: number, over: number, windSpeed: number): void {
    const u = this.material.uniforms;
    u.uEnv.value = env;
    u.uSunK.value = sunK;
    u.uOver.value = over;
    u.uRipple.value = Math.min(1.6, 0.25 + windSpeed / 12);
  }

  /** Hull footprint to keep dry (see BoatVisual). Pass undefined to disable. */
  setHull(hull: HullProfile | undefined): void {
    const u = this.material.uniforms;
    if (!hull) {
      (u.uHullZ.value as THREE.Vector3).z = 0;
      return;
    }
    (u.uHullW.value as Float32Array).set(hull.halfWidth);
    (u.uHullZ.value as THREE.Vector3).set(hull.z0, hull.dz, 1);
  }

  /** World -> boat-local matrix, refreshed every frame. */
  setBoatMatrix(root: THREE.Object3D): void {
    root.updateMatrixWorld();
    (this.material.uniforms.uHullInv.value as THREE.Matrix4).copy(root.matrixWorld).invert();
  }

  update(time: number, camera: THREE.Vector3): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    (u.uCenter.value as THREE.Vector3).copy(camera);
    // snap the dense grid to its cell size so vertices never swim across the waves
    this.near.position.set(Math.round(camera.x / this.cell) * this.cell, 0, Math.round(camera.z / this.cell) * this.cell);
    this.far.position.set(camera.x, 0, camera.z);
  }
}

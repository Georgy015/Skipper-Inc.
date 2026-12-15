import * as THREE from 'three';
import { C, SUN_DIR } from '../palette';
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
uniform vec3 uDeep;
uniform vec3 uBright;
uniform vec3 uSky;
uniform vec3 uHaze;
uniform vec3 uSunCol;
uniform float uFog;
varying vec3 vWorld;
varying vec2 vP0;
varying float vDist;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  // analytic Gerstner normal and fold (Jacobian) from the same wave set as the vertex stage
  float detail = 1.0 - 0.8 * smoothstep(250.0, 1800.0, vDist);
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
  n = normalize(n);
  float jac = (1.0 - jxx) * (1.0 - jzz) - jxz * jxz;

  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(uSunDir);
  float hn = ampSum > 0.001 ? h / ampSum : 0.0;

  // stylised depth colour: troughs deep, crests bright
  float t = smoothstep(-0.9, 0.9, hn) * 0.7 + vnoise(vP0 * 0.15 + uTime * 0.05) * 0.3;
  vec3 col = mix(uDeep, uBright, t);

  // toon-banded sun light
  float ndl = dot(n, L) * 0.5 + 0.5;
  float band = floor(ndl * 4.0) / 4.0;
  col *= 0.82 + 0.38 * band;

  // sky reflection at grazing angles
  float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
  col = mix(col, uSky, clamp(fres * 0.75, 0.0, 0.85));

  // hard sun glint
  vec3 H = normalize(L + V);
  float spec = smoothstep(0.80, 0.86, pow(max(dot(n, H), 0.0), 120.0) * 1.1);
  col += uSunCol * spec * 0.9;

  // foam: folded crests plus drifting streaks
  float nz = vnoise(vP0 * 0.55 + vec2(uTime * 0.25, -uTime * 0.18));
  float nz2 = vnoise(vP0 * 1.7 - vec2(uTime * 0.2, uTime * 0.1));
  float foamV = (0.82 - jac) * 4.5 + (nz - 0.5) * 0.7 + (nz2 - 0.5) * 0.35;
  float foam = smoothstep(0.35, 0.42, foamV) * (1.0 - smoothstep(350.0, 1500.0, vDist));
  col = mix(col, vec3(1.0), foam);
  col = mix(col, vec3(0.78, 0.93, 1.0), smoothstep(0.1, 0.35, foamV) * 0.22 * (1.0 - foam));

  // haze towards the horizon
  float fog = 1.0 - exp(-vDist * uFog);
  col = mix(col, uHaze, clamp(fog, 0.0, 1.0));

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
        uDeep: { value: new THREE.Color(C.waterDeep) },
        uBright: { value: new THREE.Color(C.waterBright) },
        uSky: { value: new THREE.Color(C.skyCyan) },
        uHaze: { value: new THREE.Color(C.skyHaze) },
        uSunCol: { value: new THREE.Color(0xfff2b0) },
        uFog: { value: 0.00085 },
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

  /** Copy the current wave set into the shader (call when sea-state sliders change). */
  syncWaves(): void {
    const uW = this.material.uniforms.uW.value as THREE.Vector4[];
    const uP = this.material.uniforms.uP.value as THREE.Vector2[];
    for (let i = 0; i < NUM_WAVES; i++) {
      uW[i].set(waves.dirX[i], waves.dirZ[i], waves.k[i], waves.amp[i]);
      uP[i].set(waves.omega[i], waves.q[i]);
    }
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

import * as THREE from 'three';
import { C, SUN_DIR } from './palette';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}
`;
const FRAG = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSun;
uniform vec3 uSunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
  float cs = dot(d, normalize(uSunDir));
  float disc = smoothstep(0.9935, 0.9945, cs);           // big flat cartoon sun
  float glow = pow(max(cs, 0.0), 24.0) * 0.35;
  col = mix(col, uSun, disc) + uSun * glow;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

function cloudTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d')!;
  const puffs: [number, number, number][] = [
    [90, 128, 54], [170, 100, 70], [260, 88, 82], [350, 108, 66], [425, 130, 48], [250, 130, 74],
  ];
  const base = '#fef0c3';
  g.fillStyle = base;
  for (const [x, y, r] of puffs) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.fillRect(60, 130, 400, 36);
  // flat cartoon underside
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = '#e8d9a8';
  g.fillRect(0, 142, 512, 60);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Sky {
  readonly group = new THREE.Group();
  private readonly dome: THREE.Mesh;

  constructor() {
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x0fb4e8) },
        uHorizon: { value: new THREE.Color(C.skyHaze) },
        uSun: { value: new THREE.Color(C.sun) },
        uSunDir: { value: new THREE.Vector3(...SUN_DIR).normalize() },
      },
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
    this.dome.renderOrder = -2;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    const tex = cloudTexture();
    const rnd = mulberry(7);
    for (let i = 0; i < 16; i++) {
      const az = rnd() * Math.PI * 2;
      const el = (9 + rnd() * 28) * (Math.PI / 180);
      const r = 900;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false }));
      sp.position.set(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, -Math.cos(az) * Math.cos(el) * r);
      const s = 220 + rnd() * 260;
      sp.scale.set(s, s * 0.375, 1);
      sp.renderOrder = -1;
      this.group.add(sp);
    }
  }

  update(camera: THREE.Vector3): void {
    this.group.position.copy(camera);
  }
}

function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

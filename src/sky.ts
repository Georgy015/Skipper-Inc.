import * as THREE from 'three';
import { ATMOSPHERE_GLSL } from './atmosphere';
import { SUN_DIR } from './palette';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}
`;
const FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform float uTime;
uniform float uCover;
uniform float uOver;
uniform float uSunK;
varying vec3 vDir;
${ATMOSPHERE_GLSL}
void main() {
  vec3 col = skyColor(normalize(vDir), normalize(uSunDir), uTime, uCover, uOver, uSunK);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

/** Procedural sky plus a live cube map of it, which the water reflects and the boat is lit from. */
export class Sky {
  readonly group = new THREE.Group();
  readonly cube: THREE.WebGLCubeRenderTarget;
  readonly sunDir = new THREE.Vector3(...SUN_DIR).normalize();
  private readonly material: THREE.ShaderMaterial;
  private readonly envScene = new THREE.Scene();
  private readonly cubeCam: THREE.CubeCamera;
  private frameCount = 0;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: this.sunDir },
        uTime: { value: 0 },
        uCover: { value: 0.5 },
        uOver: { value: 0 },
        uSunK: { value: 1 },
      },
    });
    const geo = new THREE.SphereGeometry(1000, 48, 24);
    const dome = new THREE.Mesh(geo, this.material);
    dome.renderOrder = -2;
    dome.frustumCulled = false;
    this.group.add(dome);
    const domeEnv = new THREE.Mesh(geo, this.material);
    domeEnv.frustumCulled = false;
    this.envScene.add(domeEnv);

    this.cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cubeCam = new THREE.CubeCamera(1, 2000, this.cube);
  }

  /** 0 clear .. 1 overcast. Overcast also dims the sun. */
  setCover(cover: number): void {
    const over = THREE.MathUtils.smoothstep(cover, 0.6, 1.0);
    const u = this.material.uniforms;
    u.uCover.value = cover;
    u.uOver.value = over;
    u.uSunK.value = 1 - 0.9 * over;
  }
  get over(): number { return this.material.uniforms.uOver.value as number; }
  get sunK(): number { return this.material.uniforms.uSunK.value as number; }
  get cover(): number { return this.material.uniforms.uCover.value as number; }

  update(camera: THREE.Vector3, time: number, renderer: THREE.WebGLRenderer): void {
    this.group.position.copy(camera);
    this.material.uniforms.uTime.value = time;
    if (this.frameCount++ % 4 === 0) this.cubeCam.update(renderer, this.envScene);
  }

  /** Force a cube refresh (e.g. after the weather changed). */
  refreshNow(renderer: THREE.WebGLRenderer): void {
    this.cubeCam.update(renderer, this.envScene);
  }
}

import * as THREE from 'three';
import { ATMOSPHERE_GLSL } from '../atmosphere';
import { SUN_DIR } from '../palette';

/** Shared with the sky: land fades into the same horizon haze as the water. */
export const landUniforms = {
  uSunDir: { value: new THREE.Vector3(...SUN_DIR).normalize() },
  uSunK: { value: 1 },
  uOver: { value: 0 },
  uFogK: { value: 0.00032 },
};

export function setLandSky(sunK: number, over: number): void {
  landUniforms.uSunK.value = sunK;
  landUniforms.uOver.value = over;
}

/** Adds the aerial-perspective haze (identical to the ocean's) to any standard material. */
export function withHaze<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, landUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 hzW = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hzW = instanceMatrix * hzW;
        #endif
        vWPos = (modelMatrix * hzW).xyz;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uSunDir; uniform float uSunK; uniform float uOver; uniform float uFogK;
        varying vec3 vWPos;
        ${ATMOSPHERE_GLSL}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        {
          vec3 toP = vWPos - cameraPosition;
          float hd = length(toP.xz);
          vec3 hz = normalize(vec3(toP.x, 0.0, toP.z) + vec3(1e-5));
          vec3 haze = skyBase(vec3(hz.x, 0.03, hz.z), normalize(uSunDir), uSunK, uOver);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, clamp(1.0 - exp(-hd * uFogK), 0.0, 1.0));
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'haze';
  return mat;
}

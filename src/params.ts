/**
 * All tunable numbers of the prototype live here (edited live through the debug panel).
 * Units: SI (m, kg, N, s). Boat local axes: +X right, +Y up, -Z forward.
 */
export interface Params {
  // sea state
  waveScale: number; // amplitude of the main swell, metres
  choppiness: number; // 0..1 horizontal Gerstner steepness
  waveSpeed: number; // time multiplier of the sea
  windDir: number; // degrees, direction the waves travel towards (0 = -Z, 90 = +X)
  windSpeed: number; // m/s, only pushes the hull (windage)
  // hull
  mass: number;
  buoyK: number; // N per metre of immersion, per hull point
  buoyDamp: number; // N*s/m per hull point
  inertiaRoll: number;
  inertiaPitch: number;
  inertiaYaw: number;
  angDamp: number; // extra angular damping
  // propulsion
  enginePower: number; // max thrust, N
  maxSteerDeg: number; // outboard swing
  throttleRate: number; // lever speed, 1/s
  steerRate: number; // wheel speed, 1/s
  steerReturn: number; // self-centring speed, 1/s
  // water resistance
  dragLin: number;
  dragQuad: number;
  hullSpeed: number; // m/s, displacement "hump" speed
  humpGain: number; // extra resistance at the hump
  planeStart: number; // m/s
  planeFull: number; // m/s
  planeDragCut: number; // 0..1 resistance removed when planing
  planeLift: number; // fraction of weight carried by dynamic lift when fully planing
  trimHump: number; // bow-up torque factor at the hump
  latDragLin: number;
  latDragQuad: number;
  yawDamp: number;
  rudderGain: number; // hydrodynamic rudder force
  heel: number; // banking in turns
  windage: number; // N per (m/s)^2
  // camera
  camDist: number;
  camHeight: number;
  camLag: number;
  fovBase: number;
  fovSpeed: number;
}

export const DEFAULTS: Params = {
  waveScale: 0.6,
  choppiness: 0.7,
  waveSpeed: 1,
  windDir: 25,
  windSpeed: 6,

  mass: 1500,
  buoyK: 6130,
  buoyDamp: 1100,
  inertiaRoll: 2200,
  inertiaPitch: 6000,
  inertiaYaw: 5500,
  angDamp: 350,

  enginePower: 4800,
  maxSteerDeg: 26,
  throttleRate: 0.7,
  steerRate: 2.4,
  steerReturn: 3.2,

  dragLin: 180,
  dragQuad: 26,
  hullSpeed: 3.2,
  humpGain: 0.9,
  planeStart: 4.5,
  planeFull: 9,
  planeDragCut: 0.45,
  planeLift: 0.45,
  trimHump: 0.22,
  latDragLin: 2500,
  latDragQuad: 1800,
  yawDamp: 8000,
  rudderGain: 10,
  heel: 900,
  windage: 1.6,

  camDist: 13,
  camHeight: 5,
  camLag: 3.2,
  fovBase: 58,
  fovSpeed: 0.55,
};

/** Live, mutable parameter set shared by physics, ocean and UI. */
export const P: Params = { ...DEFAULTS };

export function resetParams(): void {
  Object.assign(P, DEFAULTS);
}

export const G = 9.81;
export const MS_TO_KN = 1.943844;

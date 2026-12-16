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
  throttleReturn: number; // lever eases back to idle when W is released, 1/s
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
  waveSlope: number; // how much the hull is pushed sideways by wave slopes (rough-sea wallowing)
  // stability: the boat is rough in a hard manoeuvre but never capsizes
  rollSoftDeg: number;
  rollHardDeg: number;
  pitchSoftDeg: number;
  pitchHardDeg: number;
  rightingK: number;
  // visuals
  exposure: number;
  bloom: number;
  cloudCover: number; // 0 clear .. 1 overcast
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

  mass: 850,
  buoyK: 4300,
  buoyDamp: 600,
  inertiaRoll: 1000,
  inertiaPitch: 2800,
  inertiaYaw: 2400,
  angDamp: 130,

  enginePower: 1300,
  maxSteerDeg: 24,
  throttleRate: 0.6,
  throttleReturn: 0.2,
  steerRate: 1.7,
  steerReturn: 2.2,

  dragLin: 85,
  dragQuad: 15,
  hullSpeed: 2.6,
  humpGain: 0.9,
  planeStart: 9,
  planeFull: 14,
  planeDragCut: 0.45,
  planeLift: 0.45,
  trimHump: 0.22,
  latDragLin: 1100,
  latDragQuad: 720,
  yawDamp: 2600,
  rudderGain: 5.5,
  heel: 300,
  windage: 0.9,
  waveSlope: 0.5,
  rollSoftDeg: 20,
  rollHardDeg: 36,
  pitchSoftDeg: 18,
  pitchHardDeg: 28,
  rightingK: 110000,
  exposure: 0.95,
  bloom: 0.35,
  cloudCover: 0.4,

  camDist: 7.5,
  camHeight: 3.0,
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

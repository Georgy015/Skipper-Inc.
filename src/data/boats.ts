import type { SkipperSeat } from '../boat/skipperPose';
import type { Params } from '../params';

/**
 * Boat catalogue (data-driven). Only boat #1 exists so far; economy fields are placeholders
 * until the progression design is settled.
 */
export interface BoatSpec {
  id: string;
  name: string;
  model: string; // GLB path under public/
  lengthM: number;
  beamM: number;
  /** Rotation about Y that turns the GLB's +X bow towards the game's -Z. */
  modelYaw: number;
  /** Model-space point that is the physics centre of mass (origin sits on the resting waterline). */
  comInModel: [number, number, number];
  nodes: { wheel: string; outboard?: string; propeller: string; rudder?: string };
  /** Hull used by the physics: buoyancy points (x, z) at height y (boat frame, origin = centre of mass). */
  hull: { y: number; points: [number, number][]; sternY: number; sternZ: number; liftZ: number };
  /** Overrides of the tuning parameters (mass, power, drag...) while this boat is in use. */
  tune: Partial<Params>;
  /** How the hull meets the seabed and rocks. */
  fit: { ahead: number; astern: number; extraDraft: number; margin: number };
  /** Wake outline. */
  wake: { halfLength: number; halfBeam: number; sternZ: number };
  /** Keeps waves from being drawn over the boat's boards: the footprint (model space) the ocean leaves dry. */
  hullMask: { yMin: number; xLimit: number; maxHalf: number; inset: number };
  /** Wheel rotation at full lock, radians. */
  wheelLock: number;
  /** Local axis the wheel spins about (y = flat wheel, x = upright wheel facing aft). */
  wheelAxis: 'x' | 'y';
  /** Our own look: livery colours and a hull-shape warp so the boat is not a copy of any real model. */
  design?: {
    hullColor: string; // replaces the 'Atlantic' hull paint
    cowlColor: string; // replaces the 'Graphite' engine cowling
    bowStretch: number; // lengthens the bow (1 = unchanged)
    bowNarrow: number; // 0..1 pinch of the bow plan-view
    bowSheer: number; // metres of extra bow height
  };
  /** Where Luka sits or stands (boat frame: x right, y up, z towards the stern). */
  skipper: SkipperSeat;
  /** Where passengers sit, filled in order. */
  passengerSeats: SkipperSeat[];
  /** Where cargo crates are strapped down (boat frame: x right, y up = crate base, z towards the stern). */
  cargoSpots: { x: number; y: number; z: number; yaw: number; scale: number }[];
  // economy / progression (placeholders)
  price: number;
  reputationRequired: number;
  passengers: number;
  fuelTankL: number;
  /** Fuel use compared with the skiff (1 = same). */
  fuelBurn: number;
}

export const SKIPPER_13: BoatSpec = {
  id: 'skipper-skiff',
  name: 'Skipper Skiff',
  model: 'models/skipper13.glb',
  lengthM: 4.0,
  beamM: 1.6,
  modelYaw: Math.PI / 2,
  comInModel: [-0.1, 0.12, 0],
  nodes: { wheel: 'Wheel', outboard: 'Outboard', propeller: 'Propeller' },
  hull: { y: -0.33, points: [[-0.5, -1.7], [0.5, -1.7], [-0.68, -0.6], [0.68, -0.6], [-0.7, 0.6], [0.7, 0.6], [-0.6, 1.7], [0.6, 1.7]], sternY: -0.4, sternZ: 2.05, liftZ: -0.5 },
  tune: {},
  fit: { ahead: 1.9, astern: 1.8, extraDraft: 0, margin: 1.5 },
  wake: { halfLength: 2.0, halfBeam: 0.7, sternZ: 2.05 },
  hullMask: { yMin: 0.25, xLimit: 1.97, maxHalf: 0.8, inset: 0.05 },
  wheelLock: 2.6,
  wheelAxis: 'y',
  design: { hullColor: '#d9531e', cowlColor: '#16424a', bowStretch: 1.1, bowNarrow: 0.28, bowSheer: 0.12 },
  skipper: { pose: 'seated', hips: { x: 0.14, y: 0.3, z: 0.8 }, yaw: 0, footReach: 0.35, feetY: 0.0 },
  // customers sit side by side on the bow hatch facing Luka; a third would take the bench beside him
  passengerSeats: [
    { pose: 'seated', hips: { x: -0.25, y: 0.3, z: -1.4 }, yaw: Math.PI - 0.2, footReach: 0.4, feetY: 0.0 },
    { pose: 'seated', hips: { x: 0.25, y: 0.3, z: -1.4 }, yaw: Math.PI + 0.2, footReach: 0.4, feetY: 0.0 },
    { pose: 'seated', hips: { x: -0.42, y: 0.3, z: 0.8 }, yaw: 0, footReach: 0.35, feetY: 0.0 },
  ],
  cargoSpots: [
    { x: 0, y: 0.19, z: -1.5, yaw: 0.1, scale: 0.55 },
    { x: 0, y: 0.18, z: 1.5, yaw: -0.08, scale: 0.6 },
  ],
  price: 0,
  reputationRequired: 0,
  passengers: 4,
  fuelTankL: 24,
  fuelBurn: 1,
};

/**
 * Cove 67: compact cabin cruiser for the longer jobs. Model axes: +X bow, y up, origin on the waterline.
 * Heavier, slower to answer the helm, steadier in a chop and thirstier than the skiff.
 */
export const COVE_67: BoatSpec = {
  id: 'cove67',
  name: 'Cove 67',
  model: 'models/cove67.glb',
  lengthM: 7.5,
  beamM: 2.54,
  modelYaw: Math.PI / 2,
  comInModel: [-0.3, 0.22, 0],
  nodes: { wheel: 'Wheel', propeller: 'Propeller', rudder: 'Rudder' },
  hull: {
    y: -0.65,
    points: [[-0.8, -2.6], [0.8, -2.6], [-1.05, -0.9], [1.05, -0.9], [-1.1, 1.0], [1.1, 1.0], [-0.9, 2.8], [0.9, 2.8]],
    sternY: -0.7,
    sternZ: 2.9,
    liftZ: -0.8,
  },
  tune: {
    mass: 3300, buoyK: 14500, buoyDamp: 2600, inertiaRoll: 9500, inertiaPitch: 36000, inertiaYaw: 31000, angDamp: 5200,
    enginePower: 13500, maxSteerDeg: 28, throttleRate: 0.4, throttleReturn: 0.15, steerRate: 1.2, steerReturn: 1.6,
    dragLin: 330, dragQuad: 50, hullSpeed: 3.6, humpGain: 0.8, planeStart: 10, planeFull: 16, planeDragCut: 0.35, planeLift: 0.38,
    latDragLin: 4200, latDragQuad: 2600, yawDamp: 26000, rudderGain: 20, heel: 2200, windage: 2, rightingK: 900000,
    camDist: 12, camHeight: 4.6,
  },
  fit: { ahead: 3.2, astern: 3.0, extraDraft: 0.4, margin: 2.4 },
  wake: { halfLength: 3.2, halfBeam: 1.1, sternZ: 2.9 },
  hullMask: { yMin: 0.03, xLimit: 4.2, maxHalf: 1.3, inset: 0.06 },
  wheelLock: 3.2,
  wheelAxis: 'x',
  skipper: { pose: 'seated', hips: { x: 0.47, y: 0.58, z: 0.2 }, yaw: 0, footReach: 0.35, feetY: -0.18, wheelPlane: 'upright' },
  // customers share the aft seat; a third would take the companion chair beside Luka
  passengerSeats: [
    { pose: 'seated', hips: { x: -0.32, y: 0.7, z: 2.5 }, yaw: 0, footReach: 0.4, feetY: 0.48 },
    { pose: 'seated', hips: { x: 0.32, y: 0.7, z: 2.5 }, yaw: 0, footReach: 0.4, feetY: 0.48 },
    { pose: 'seated', hips: { x: -0.47, y: 0.58, z: 0.2 }, yaw: 0, footReach: 0.35, feetY: -0.18 },
  ],
  cargoSpots: [
    // pyramid on the aft deck: three on the floor, two on top, one on the peak
    { x: -0.62, y: 0.03, z: 2.5, yaw: 0.05, scale: 0.8 },
    { x: 0.02, y: 0.03, z: 2.5, yaw: -0.04, scale: 0.8 },
    { x: 0.66, y: 0.03, z: 2.5, yaw: 0.07, scale: 0.8 },
    { x: -0.3, y: 0.61, z: 2.5, yaw: -0.06, scale: 0.8 },
    { x: 0.34, y: 0.61, z: 2.5, yaw: 0.05, scale: 0.8 },
    { x: 0.02, y: 1.19, z: 2.5, yaw: 0.1, scale: 0.8 },
  ],
  price: 2500,
  reputationRequired: 25,
  passengers: 6,
  fuelTankL: 140,
  fuelBurn: 3.12,
};

export const BOATS: BoatSpec[] = [SKIPPER_13, COVE_67];
export const boatById = (id: string): BoatSpec => BOATS.find((b) => b.id === id) ?? SKIPPER_13;

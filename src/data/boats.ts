import type { SkipperSeat } from '../boat/skipperPose';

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
  nodes: { wheel: string; outboard: string; propeller: string };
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
  // economy / progression (placeholders)
  price: number;
  reputationRequired: number;
  passengers: number;
  fuelTankL: number;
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
  design: { hullColor: '#d9531e', cowlColor: '#16424a', bowStretch: 1.1, bowNarrow: 0.28, bowSheer: 0.12 },
  skipper: { pose: 'seated', hips: { x: 0.14, y: 0.3, z: 0.8 }, yaw: 0, footReach: 0.35, feetY: 0.0 },
  passengerSeats: [
    { pose: 'seated', hips: { x: -0.42, y: 0.3, z: 0.8 }, yaw: 0, footReach: 0.35, feetY: 0.0 },
    { pose: 'seated', hips: { x: 0.0, y: 0.42, z: -1.15 }, yaw: Math.PI, footReach: 0.4, feetY: 0.0 },
  ],
  price: 0,
  reputationRequired: 0,
  passengers: 4,
  fuelTankL: 24,
};

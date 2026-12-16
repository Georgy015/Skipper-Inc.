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
  // economy / progression (placeholders)
  price: number;
  reputationRequired: number;
  passengers: number;
  fuelTankL: number;
}

export const SKIPPER_13: BoatSpec = {
  id: 'skipper13',
  name: 'Skipper 13',
  model: 'models/skipper13.glb',
  lengthM: 4.0,
  beamM: 1.6,
  modelYaw: Math.PI / 2,
  comInModel: [-0.1, 0.12, 0],
  nodes: { wheel: 'Wheel', outboard: 'Outboard', propeller: 'Propeller' },
  price: 0,
  reputationRequired: 0,
  passengers: 4,
  fuelTankL: 24,
};

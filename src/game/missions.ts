/**
 * Mission catalogue and economy rules. Pure data and maths (no rendering), so it can be unit-tested
 * and later balanced or loaded from JSON without touching the game loop.
 *
 * World coordinates are metres. +X east, -Z north (heading 0 = north).
 */
export interface Place {
  id: string;
  name: string;
  /** Mooring / drop-off point on the water. */
  dock: { x: number; z: number };
  /** home = the main port, port = a harbour with a job board, site = open-water dive/fishing spot, rig = offshore platform. */
  kind: 'home' | 'port' | 'site' | 'rig';
}

export const PLACES: Record<string, Place> = {
  georgetown: { id: 'georgetown', name: 'Georgetown', dock: { x: 0, z: 0 }, kind: 'home' },
  reef: { id: 'reef', name: 'Reef Shoal', dock: { x: 190, z: -430 }, kind: 'site' },
  palm: { id: 'palm', name: 'Palm Cay', dock: { x: -470, z: -690 }, kind: 'port' },
  coral: { id: 'coral', name: 'Coral Gardens', dock: { x: 690, z: -335 }, kind: 'site' },
  pelican: { id: 'pelican', name: 'Pelican Rock', dock: { x: -285, z: 560 }, kind: 'port' },
  cutlass: { id: 'cutlass', name: 'Cutlass Bay', dock: { x: 880, z: 640 }, kind: 'port' },
  rig: { id: 'rig', name: 'Anchor Rig', dock: { x: 1180, z: -900 }, kind: 'rig' },
  sunset: { id: 'sunset', name: 'Sunset Cay', dock: { x: -1260, z: 300 }, kind: 'port' },
  wreck: { id: 'wreck', name: 'Santa Maria Wreck', dock: { x: -250, z: -1050 }, kind: 'site' },
};

export type CargoKind = 'passengers' | 'divers' | 'cargo';

export interface Mission {
  id: string;
  title: string;
  blurb: string;
  kind: CargoKind;
  /** What the player is carrying, shown in the HUD. */
  load: string;
  /** Label of the condition bar. */
  conditionLabel: string;
  to: string; // place id
  basePay: number; // dollars at 100 % condition
  rep: number; // reputation gained at full condition
  repRequired: number;
  /** How easily the load is hurt by slams and a rough ride (1 = normal). */
  fragility: number;
  /** Condition lost per second regardless of the ride (melting ice). */
  decayPerSec?: number;
  /** Rescue jobs: reach the pick-up point within the time limit, then bring the people to `to`. */
  rescue?: { spot: Place; limitSec: number; pickupSec: number; failRep: number; boat?: boolean };
  /** Dangerous cargo: the job is aborted if condition drops below `minCondition` or the boat is driven faster than `maxKnots`. */
  hazard?: { minCondition: number; maxKnots: number };
  /** Needs this boat or a bigger one (id from data/boats.ts). */
  minBoat?: string;
  /** Port the job is picked up at (default Georgetown). */
  from?: string;
  /** Characters who ride along (ids from data/characters.ts); they appear in the boat while the mission runs. */
  crew?: string[];
  /** Seconds the boat must sit still at the drop-off. */
  unloadSec: number;
  /** Par time in seconds for the speed bonus. */
  parSec: number;
}

export const MISSIONS: Mission[] = [
  { id: 'fishermen', title: 'Fishermen to Reef Shoal', blurb: 'Two old salts want to be on the reef before the bite starts. Easy water, easy money.', kind: 'passengers', load: '2 fishermen', crew: ['ivan', 'branko'], conditionLabel: 'Fishermen\'s mood', to: 'reef', basePay: 70, rep: 4, repRequired: 0, fragility: 0.8, unloadSec: 3, parSec: 120 },
  { id: 'friends', title: 'Friends to Palm Cay', blurb: 'A group of friends is off to the neighbouring port for the weekend. They will not enjoy a soaking.', kind: 'passengers', load: '2 friends', crew: ['mia', 'nico'], conditionLabel: 'Passengers\' mood', to: 'palm', basePay: 140, rep: 6, repRequired: 4, fragility: 1.1, unloadSec: 3, parSec: 190 },
  { id: 'palm_catch', from: 'palm', title: 'Fresh catch to Georgetown', blurb: 'The Palm Cay boats landed more than the little market can sell. Georgetown pays well for fresh fish: keep it cool and dry.', kind: 'cargo', load: 'Fish crates', conditionLabel: 'Catch freshness', to: 'georgetown', basePay: 150, rep: 4, repRequired: 6, fragility: 0.9, decayPerSec: 0.03, unloadSec: 4, parSec: 210 },
  { id: 'divers', title: 'Divers to Coral Gardens', blurb: 'Two divers and a pile of gear. They want a gentle ride and a very still boat at the dive flag.', kind: 'divers', load: '2 divers + gear', crew: ['tara', 'marin'], conditionLabel: 'Divers\' mood', to: 'coral', basePay: 210, rep: 8, repRequired: 8, fragility: 1.0, unloadSec: 6, parSec: 190 },
  { id: 'pelican_men', from: 'pelican', title: 'Fishermen home from Pelican Rock', blurb: 'Ivan and Branko have had their fill of the rock and want a lift back to Georgetown before dark.', kind: 'passengers', load: '2 fishermen', crew: ['ivan', 'branko'], conditionLabel: 'Fishermen\'s mood', to: 'georgetown', basePay: 120, rep: 5, repRequired: 10, fragility: 0.8, unloadSec: 3, parSec: 170 },
  { id: 'wreck', title: 'Divers to the Santa Maria wreck', blurb: 'A rusting steamer lies on a sandbank far out north. Tara and Marin want to be over her at slack water. Long, open crossing: keep the ride gentle.', kind: 'divers', load: '2 divers + gear', crew: ['tara', 'marin'], conditionLabel: 'Divers\' mood', to: 'wreck', basePay: 380, rep: 11, repRequired: 12, fragility: 1.0, unloadSec: 7, parSec: 290 },
  { id: 'gear', title: 'Fishing gear to Pelican Rock', blurb: 'Nets, traps and tackle for the keeper on the rock. Gear is tough, but do not drown it.', kind: 'cargo', load: 'Fishing gear', conditionLabel: 'Cargo condition', to: 'pelican', basePay: 260, rep: 9, repRequired: 14, fragility: 0.6, unloadSec: 4, parSec: 170 },
  { id: 'cutlass_empties', from: 'cutlass', title: 'Empty casks to Georgetown', blurb: 'The Cutlass Bay bar is sending its empties back to the cooper in town. A long, boring, well-paid run.', kind: 'cargo', load: 'Empty casks', conditionLabel: 'Cargo condition', to: 'georgetown', basePay: 360, rep: 10, repRequired: 20, fragility: 0.7, unloadSec: 4, parSec: 290 },
  { id: 'rum', title: 'Rum to Cutlass Bay', blurb: 'Crates of the good stuff for the Cutlass Bay bar. Every broken bottle comes out of your pay.', kind: 'cargo', load: 'Rum crates', conditionLabel: 'Cargo condition', to: 'cutlass', basePay: 420, rep: 12, repRequired: 24, fragility: 1.5, unloadSec: 4, parSec: 260 },
  { id: 'sunset_haul', from: 'sunset', title: 'Fish market haul to Georgetown', blurb: 'Sunset Cay lands the best snapper in the islands. The market in Georgetown wants it today.', kind: 'cargo', load: 'Snapper boxes', conditionLabel: 'Catch freshness', to: 'georgetown', basePay: 520, rep: 14, repRequired: 30, fragility: 0.9, decayPerSec: 0.05, unloadSec: 4, parSec: 340 },
  { id: 'chem', title: 'Chemical drums to Cutlass Bay', blurb: 'Sealed drums of pool and fish-farm chemicals for the Cutlass Bay depot. Dangerous cargo: smooth hands, no hurry.', kind: 'cargo', load: 'Chemical drums (dangerous)', conditionLabel: 'Drum integrity', to: 'cutlass', basePay: 550, rep: 14, repRequired: 35, fragility: 0.7, unloadSec: 5, parSec: 330, hazard: { minCondition: 80, maxKnots: 20 }, minBoat: 'cove67' },
  { id: 'oil', title: 'Oil tanks to Anchor Rig', blurb: 'Sealed drums for the offshore rig. Heavy, awkward, and nobody wants a leak. Long haul.', kind: 'cargo', load: 'Oil tanks', conditionLabel: 'Cargo condition', to: 'rig', basePay: 640, rep: 16, repRequired: 38, fragility: 1.3, unloadSec: 5, parSec: 330 },
  { id: 'blast', title: 'Blasting charges to Anchor Rig', blurb: 'Explosives for the rig crew. One hard knock or a reckless dash and the job is off. Cove 67 or bigger only.', kind: 'cargo', load: 'Blasting charges (dangerous)', conditionLabel: 'Crate integrity', to: 'rig', basePay: 830, rep: 18, repRequired: 45, fragility: 0.7, unloadSec: 6, parSec: 420, hazard: { minCondition: 80, maxKnots: 20 }, minBoat: 'cove67' },
  { id: 'ice', title: 'Ice to Sunset Cay', blurb: 'The fish market is out of ice. It is melting while you read this. Fast and smooth.', kind: 'cargo', load: 'Ice blocks', conditionLabel: 'Ice left', to: 'sunset', basePay: 820, rep: 20, repRequired: 55, fragility: 0.9, decayPerSec: 0.09, unloadSec: 4, parSec: 300 },
];

// ---- economy -------------------------------------------------------------------------------------

/** Reputation lost when a dangerous-cargo job is aborted. */
export const HAZARD_FAIL_REP = -8;
export const KNOT = 0.5144; // m/s per knot

export const FUEL_PRICE = 2.5; // $ per litre
export const TOW_FEE = 60;
export const TOW_REP = -3;
export const START_MONEY = 100;
/** Litres per minute at a given throttle lever position (-0.5..1); a small idle burn when stopped. */
export function fuelRateLPerMin(throttle: number): number {
  return 0.06 + 2.3 * Math.pow(Math.min(1, Math.abs(throttle)), 1.6);
}

export function distanceBetween(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function missionOrigin(m: Mission): string {
  return m.from ?? 'georgetown';
}

export function missionDistance(m: Mission): number {
  if (m.rescue) return distanceBetween(PLACES[missionOrigin(m)].dock, m.rescue.spot.dock) + distanceBetween(m.rescue.spot.dock, PLACES[m.to].dock);
  return distanceBetween(PLACES[missionOrigin(m)].dock, PLACES[m.to].dock);
}

/** Places with a job board: the home port and the other harbours. */
export const PORTS_WITH_BOARD = Object.values(PLACES).filter((p) => p.kind === 'home' || p.kind === 'port');

/** Damage (condition points) taken this frame from a slam and a bad ride. */
export function damageStep(dt: number, fragility: number, slam: number, comfort: number): number {
  const slamD = fragility * 14 * slam * dt;
  const rideD = comfort < 40 ? fragility * 0.35 * ((40 - comfort) / 40) * dt : 0;
  return slamD + rideD;
}

export interface Payout {
  pay: number;
  rep: number;
  bonus: number;
  conditionPct: number;
  onTime: boolean;
}

export function payoutFor(m: Mission, condition: number, seconds: number): Payout {
  const c = Math.max(0, Math.min(100, condition));
  const onTime = seconds <= m.parSec;
  const base = m.basePay * (0.35 + 0.65 * (c / 100));
  const bonus = onTime && c >= 50 ? Math.round(base * 0.15) : 0;
  const repK = c >= 80 ? 1 : c >= 50 ? 0.7 : c >= 25 ? 0.4 : -0.5;
  return { pay: Math.round(base), bonus, rep: Math.round(m.rep * repK * 10) / 10, conditionPct: Math.round(c), onTime };
}

// ---- progression ---------------------------------------------------------------------------------

export const RANKS: { rep: number; name: string }[] = [
  { rep: 0, name: 'Deckhand' },
  { rep: 15, name: 'Local Skipper' },
  { rep: 40, name: 'Harbour Captain' },
  { rep: 70, name: 'Master Captain' },
  { rep: 100, name: 'Yacht Captain' },
];

/** Boats that reputation will unlock (purchase comes with the shop). */
export const UNLOCKS: { rep: number; name: string }[] = [
  { rep: 25, name: 'Cove 67 cabin cruiser' },
  { rep: 55, name: 'Offshore Trawler' },
  { rep: 90, name: 'Luxury Yacht' },
];

export function rankFor(rep: number): string {
  let n = RANKS[0].name;
  for (const r of RANKS) if (rep >= r.rep) n = r.name;
  return n;
}

export function nextUnlock(rep: number): { rep: number; name: string } | undefined {
  return UNLOCKS.find((u) => rep < u.rep);
}

import { PLACES, distanceBetween, type Mission, type Place } from './missions';

/** Rescue jobs: occasional, time-limited emergencies that need the Cove 67 or better. */
export const RESCUE_MIN_REP = 30;
export const RESCUE_CHANCE = 0.35; // per mooring, once the cooldown is over
export const RESCUE_COOLDOWN = 120; // seconds between rolls
export const RESCUE_FAIL_REP = 5;
export const RESCUE_PICKUP_SEC = 4;
/** Rescue boats must be at least this far down the boat list (the Cove 67). */
export const RESCUE_MIN_BOAT = 'cove67';
/** Pay premium over a normal job of the same length. */
export const RESCUE_PREMIUM = 1.3;
/** Assumed cruising speed (m/s) for the time limit. */
const CRUISE = 8.5;

export interface RescueSpot {
  name: string;
  x: number;
  z: number;
}

/** Open-water spots where people can get into trouble, all in deep water the Cove can reach. */
export const RESCUE_SPOTS: RescueSpot[] = [
  { name: 'off Reef Shoal', x: 260, z: -560 },
  { name: 'north of Georgetown', x: -20, z: -420 },
  { name: 'east of Coral Gardens', x: 800, z: -200 },
  { name: 'east of Spyglass Islet', x: 620, z: 120 },
  { name: 'south of Georgetown', x: 0, z: 330 },
  { name: 'north of Pelican Rock', x: -200, z: 380 },
  { name: 'off Cutlass Bay', x: 700, z: 520 },
  { name: 'west of Palm Cay', x: -620, z: -560 },
  { name: 'east of Sunset Cay', x: -1100, z: 200 },
  { name: 'open sea to the west', x: -800, z: -350 },
  { name: 'near the Santa Maria wreck', x: -150, z: -940 },
  { name: 'by the Anchor Rig', x: 1100, z: -780 },
];

interface Variant {
  who: string;
  crew: string[];
  title: (where: string) => string;
  blurb: string;
  label: string;
  mood: string;
  /** A boat in trouble is drifting at the spot (shown in the world and on the map). */
  boat?: boolean;
}

const VARIANTS: Variant[] = [
  { who: 'divers', crew: ['tara', 'marin'], title: (w) => `RESCUE: Divers adrift ${w}`, blurb: 'Their boat has gone and the current is taking them out. They have a few minutes of air.', label: '2 divers', mood: 'Divers\' mood' },
  { who: 'fishermen', crew: ['ivan', 'branko'], title: (w) => `RESCUE: Fishermen in trouble ${w}`, blurb: 'A small fishing boat is taking water. Two men are clinging to the wreck.', label: '2 fishermen', mood: 'Fishermen\'s mood', boat: true },
  { who: 'beachgoers', crew: ['mia', 'nico'], title: (w) => `RESCUE: Swimmers swept out ${w}`, blurb: 'Two beachgoers were carried out by the current and cannot get back.', label: '2 beachgoers', mood: 'Swimmers\' mood' },
  { who: 'sailors', crew: ['mia', 'nico'], title: (w) => `RESCUE: Boat adrift ${w}`, blurb: 'Their engine died and the wind is pushing them towards the rocks. Look for the smoke signal.', label: '2 sailors', mood: 'Sailors\' mood', boat: true },
];

/** Time allowed to reach the pick-up point, in seconds, rounded to 5. */
export function rescueTimeLimit(distance: number): number {
  return Math.max(40, Math.ceil((distance / CRUISE + 15) / 5) * 5);
}

/** Builds a rescue offer for the harbour `port` (or nothing if no spot is in a sensible range). */
export function makeRescue(port: string, rnd: () => number = Math.random): Mission | undefined {
  const from = PLACES[port].dock;
  const spots = RESCUE_SPOTS.filter((s) => {
    const d = distanceBetween(from, s);
    return d >= 250 && d <= 1000;
  });
  if (!spots.length) return undefined;
  const spot = spots[Math.floor(rnd() * spots.length) % spots.length];
  const v = VARIANTS[Math.floor(rnd() * VARIANTS.length) % VARIANTS.length];
  const toSpot = distanceBetween(from, spot);
  const home = PLACES.georgetown.dock;
  const back = distanceBetween(spot, home);
  const limit = rescueTimeLimit(toSpot);
  const place: Place = { id: 'rescue', name: `Rescue point ${spot.name}`, dock: { x: spot.x, z: spot.z }, kind: 'site' };
  return {
    id: 'rescue',
    from: port,
    title: v.title(spot.name),
    blurb: v.blurb,
    kind: 'passengers',
    load: v.label,
    crew: v.crew,
    conditionLabel: v.mood,
    to: 'georgetown',
    basePay: Math.max(120, Math.round((RESCUE_PREMIUM * 0.4 * (toSpot + back)) / 5) * 5),
    rep: 8,
    repRequired: RESCUE_MIN_REP,
    fragility: 1.2,
    unloadSec: 3,
    parSec: Math.round((back / 7 + 30) / 5) * 5,
    rescue: { spot: place, limitSec: limit, pickupSec: RESCUE_PICKUP_SEC, failRep: RESCUE_FAIL_REP, boat: v.boat },
  };
}

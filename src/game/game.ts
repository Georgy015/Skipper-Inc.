import {
  FUEL_PRICE, HAZARD_FAIL_REP, KNOT, MISSIONS, PLACES, PORTS_WITH_BOARD, TOW_FEE, TOW_REP, damageStep, distanceBetween, fuelRateLPerMin, missionDistance, missionOrigin,
  payoutFor, type Mission, type Payout, type Place,
} from './missions';
import { BOATS, boatById, type BoatSpec } from '../data/boats';
import { RESCUE_CHANCE, RESCUE_COOLDOWN, RESCUE_MIN_BOAT, RESCUE_MIN_REP, makeRescue } from './rescue';
import { freshSave, loadSave, wipeSave, writeSave, type SaveData } from './save';

export type Phase = 'dock' | 'free' | 'sailing' | 'result';

export interface Result {
  ok: boolean;
  title: string;
  lines: string[];
  pay: number;
  rep: number;
  payout?: Payout;
  towed: boolean;
}

/** What the game needs to know about the boat each frame. */
export interface BoatState {
  x: number;
  z: number;
  speed: number; // m/s, absolute
  throttle: number; // lever -0.5..1
  slam: number; // 0..1
  comfort: number; // 0..100
}

export interface GameHooks {
  toast: (msg: string, kind?: 'info' | 'good' | 'bad') => void;
  /** Put the boat back at Georgetown. */
  teleportHome: () => void;
  /** Swap the boat model, physics and camera for another boat. */
  switchBoat: (b: BoatSpec) => void;
  changed: () => void; // phase / panel data changed -> rebuild overlays
}

export const DOCK_RADIUS = 16; // m, around a mooring point
export const DOCK_MAX_SPEED = 1.7; // m/s (~3.3 kn) to count as "stopped"
export const WRECKED_REP = -6; // reputation lost when the load is ruined and the job is aborted
const HAZARD_CHANCE = 0.22; // chance per fresh board that a dangerous-cargo job is on it
const BOARD_REFRESH = 120; // seconds before a harbour's board is re-dealt
const BOARD_LEAVE = 45; // m from the port before the board closes

export class Game {
  save: SaveData;
  phase: Phase = 'dock';
  mission?: Mission;
  condition = 100;
  elapsed = 0;
  unload = 0; // seconds spent stopped at the drop-off
  result?: Result;
  dead = false; // out of fuel
  private deadTimer = 0;
  private lowFuelWarned = false;
  private lastTrack = 0;
  /** Where the on-screen marker points. */
  target: Place = PLACES.georgetown;
  distance = 0;
  bearing = 0; // radians, world heading from the boat to the target (0 = north)
  inZone = false;
  /** The harbour the boat is moored at (job board and refuelling apply there). */
  port = 'georgetown';
  /** A rescue call waiting at this harbour (shown on top of the board). */
  offer?: Mission;
  /** Rescue run: heading for the survivors (pickup) or bringing them home (deliver). */
  stage: 'pickup' | 'deliver' = 'deliver';
  /** Seconds spent over the speed limit of a dangerous load. */
  overspeed = 0;
  rescueLeft = 0; // seconds left to reach the survivors
  rng: () => number = Math.random;
  private clock = 0;
  /** Which jobs are up on each harbour's board right now (a few at a time, refreshed every couple of minutes). */
  private boards: Record<string, string[]> = {};
  private boardAt: Record<string, number> = {};
  /** Testing: list every job instead of today's few. */
  showAll = false;
  private nextRoll = 0; // game seconds before another rescue call can come in
  /** After casting off the board stays shut until the boat has moved away. */
  private castOffHold = false;

  /** Tank size and fuel appetite of the boat in use (set by setBoat). */
  tank = 24;
  fuelBurn = 1;

  constructor(private readonly hooks: GameHooks) {
    this.save = loadSave();
    this.setBoat(boatById(this.save.boat));
    this.refreshBoard();
  }

  /** Switch to one of the player's boats: tank, fuel use and the saved choice follow it. */
  setBoat(b: BoatSpec): void {
    this.tank = b.fuelTankL;
    this.fuelBurn = b.fuelBurn;
    this.save.boat = b.id;
    this.save.fuel = Math.min(this.tank, this.save.fuel);
    this.persist();
  }

  ownsBoat(id: string): boolean {
    return this.save.owned.includes(id);
  }

  /** Buy a boat (needs reputation and money). The new boat comes with a full tank. */
  buyBoat(b: BoatSpec): void {
    if (this.phase !== 'dock' || this.ownsBoat(b.id)) return;
    if (this.save.rep < b.reputationRequired) return this.hooks.toast(`${b.name} needs reputation ${b.reputationRequired}`, 'bad');
    if (this.save.money < b.price) return this.hooks.toast(`${b.name} costs $${b.price}`, 'bad');
    this.save.money -= b.price;
    this.save.owned.push(b.id);
    this.hooks.toast(`You bought the ${b.name}!`, 'good');
    this.useBoat(b);
  }

  /** Take another owned boat out. */
  useBoat(b: BoatSpec): void {
    if (this.phase !== 'dock' || !this.ownsBoat(b.id)) return;
    this.hooks.switchBoat(b);
    this.save.fuel = b.fuelTankL; // boats are kept topped up in harbour
    this.setBoat(b);
    this.refreshBoard(true); // the right jobs for this boat
    this.hooks.changed();
  }

  /** Jobs on today's board here. Georgetown lists a few; the small harbours often have nothing. */
  refreshBoard(force = false): void {
    const port = this.port;
    if (!force && this.boardAt[port] !== undefined && this.clock - this.boardAt[port] < BOARD_REFRESH) return;
    this.boardAt[port] = this.clock;
    const pool = MISSIONS.filter((m) => missionOrigin(m) === port && this.isUnlocked(m) && this.boatOk(m) && !m.hazard);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const home = port === 'georgetown';
    const n = home ? Math.min(pool.length, 1 + Math.floor(this.rng() * 3)) : this.rng() < 0.6 ? 1 : 0;
    this.boards[port] = pool.slice(0, n).map((m) => m.id);
    // dangerous cargo is rare: only now and then does one turn up on the board
    const risky = MISSIONS.filter((m) => m.hazard && missionOrigin(m) === port && this.isUnlocked(m) && this.boatOk(m));
    if (risky.length && this.rng() < HAZARD_CHANCE) this.boards[port].unshift(risky[Math.floor(this.rng() * risky.length) % risky.length].id);
  }

  boatOk(m: Mission): boolean {
    return !m.minBoat || this.boatAtLeast(m.minBoat);
  }

  /** What the job board here shows. */
  jobsHere(): Mission[] {
    const all = MISSIONS.filter((m) => missionOrigin(m) === this.port);
    if (this.showAll) return all;
    const ids = this.boards[this.port] ?? [];
    return all.filter((m) => ids.includes(m.id) && this.isUnlocked(m) && this.boatOk(m));
  }

  /** Rescue calls need the Cove 67 or a bigger boat. */
  canRescue(): boolean {
    return this.boatAtLeast(RESCUE_MIN_BOAT);
  }

  /** Is the boat in use this one or a bigger one? */
  boatAtLeast(id: string): boolean {
    return BOATS.findIndex((b) => b.id === this.save.boat) >= BOATS.findIndex((b) => b.id === id);
  }

  /** Sometimes a rescue call is waiting when you moor (not too often, and only for a big enough boat). */
  rollOffer(): void {
    this.offer = undefined;
    if (this.save.rep < RESCUE_MIN_REP || !this.canRescue() || this.clock < this.nextRoll) return;
    this.nextRoll = this.clock + RESCUE_COOLDOWN;
    if (this.rng() < RESCUE_CHANCE) this.offer = makeRescue(this.port, this.rng);
  }

  /** Something (or someone) is on board that can be hurt. */
  get loaded(): boolean {
    return this.phase === 'sailing' && !!this.mission && !(this.mission.rescue && this.stage === 'pickup');
  }

  /** Testing: put a rescue call on the board right now (ignores reputation, boat and cooldown). */
  forceRescue(): boolean {
    if (this.phase !== 'dock') return false;
    this.offer = makeRescue(this.port, this.rng);
    this.hooks.changed();
    return !!this.offer;
  }

  /** Crates on deck right now: ordinary cargo, dangerous cargo or nothing. */
  get cargoAboard(): 'cargo' | 'hazard' | null {
    const m = this.mission;
    if (this.phase !== 'sailing' || !m || m.kind !== 'cargo') return null;
    return m.hazard ? 'hazard' : 'cargo';
  }

  /** People who are actually in the boat right now. */
  get crewAboard(): string[] {
    const m = this.mission;
    if (this.phase !== 'sailing' || !m) return [];
    if (m.rescue && this.stage === 'pickup') return [];
    return m.crew ?? [];
  }

  get fuel(): number {
    return this.save.fuel;
  }
  get money(): number {
    return this.save.money;
  }
  get rep(): number {
    return this.save.rep;
  }
  get engineOk(): boolean {
    return this.save.fuel > 0;
  }

  isUnlocked(m: Mission): boolean {
    return this.save.rep >= m.repRequired;
  }

  /** Litres a round trip needs at a sensible cruise (about 75 % lever), rounded up. */
  fuelEstimate(m: Mission): number {
    const back = distanceBetween(PLACES[m.to].dock, PLACES.georgetown.dock);
    const secs = (missionDistance(m) + back) / 5.0;
    return Math.ceil((fuelRateLPerMin(0.75) * this.fuelBurn * secs) / 60);
  }

  refuelCost(): number {
    return Math.ceil((this.tank - this.save.fuel) * FUEL_PRICE);
  }

  refuel(): void {
    if (this.phase !== 'dock') return;
    const litres = this.tank - this.save.fuel;
    if (litres <= 0.05) return;
    const affordable = Math.min(litres, this.save.money / FUEL_PRICE);
    if (affordable < 0.05) {
      this.hooks.toast('Not enough money for fuel', 'bad');
      return;
    }
    this.save.fuel += affordable;
    this.save.money -= affordable * FUEL_PRICE;
    this.dead = false;
    this.hooks.toast(`Refuelled ${affordable.toFixed(1)} L`, 'good');
    this.persist();
    this.hooks.changed();
  }

  accept(id: string): void {
    const m = this.offer?.id === id ? this.offer : this.jobsHere().find((x) => x.id === id);
    if (!m || this.phase !== 'dock' || !this.isUnlocked(m) || missionOrigin(m) !== this.port) return;
    this.mission = m;
    this.condition = 100;
    this.elapsed = 0;
    this.unload = 0;
    this.offer = undefined;
    this.overspeed = 0;
    if (m.rescue) {
      this.stage = 'pickup';
      this.rescueLeft = m.rescue.limitSec;
      this.target = m.rescue.spot;
      this.phase = 'sailing';
      this.hooks.toast(`Rescue call! Reach the survivors within ${m.rescue.limitSec} s.`, 'bad');
      this.hooks.changed();
      return;
    }
    this.stage = 'deliver';
    this.target = PLACES[m.to];
    this.phase = 'sailing';
    this.hooks.toast(`Loaded: ${m.load}. Head for ${this.target.name}.`, 'info');
    this.hooks.changed();
  }

  /** Leave the board without taking a job. */
  castOff(): void {
    if (this.phase === 'dock') {
      this.castOffHold = true;
      this.offer = undefined;
      this.phase = 'free';
      this.hooks.changed();
    }
  }

  continueFromResult(): void {
    if (this.phase !== 'result') return;
    const towed = this.result?.towed;
    this.result = undefined;
    this.mission = undefined;
    this.target = PLACES.georgetown;
    if (towed) {
      this.hooks.teleportHome();
      this.port = 'georgetown';
      this.phase = 'dock';
      this.refreshBoard();
      this.rollOffer();
    } else {
      this.phase = 'free';
    }
    this.hooks.changed();
  }

  /** Call the tow boat: costs money and ends the current job. */
  callTow(auto = false): void {
    if (this.phase === 'result' || (this.phase === 'dock' && !auto)) return;
    const fee = Math.min(TOW_FEE, Math.round(this.save.money));
    this.save.money -= fee;
    let rep = 0;
    const lines = [auto ? 'The engine died. A tow boat hauled you back to Georgetown.' : 'You called the tow boat back to Georgetown.', `Tow fee: $${fee}`];
    if (this.mission) {
      rep = TOW_REP;
      lines.push(`Job abandoned: ${this.mission.title}`, `Reputation ${TOW_REP}`);
    }
    this.save.rep = Math.max(0, this.save.rep + rep);
    // the tow crew tops the tank up a little so you can move again
    this.save.fuel = Math.max(this.save.fuel, Math.min(this.tank, 4));
    this.dead = false;
    this.persist();
    this.result = { ok: false, title: auto ? 'Out of fuel!' : 'Towed home', lines, pay: -fee, rep, towed: true };
    this.phase = 'result';
    this.hooks.changed();
  }

  resetProgress(): void {
    wipeSave();
    this.save = freshSave();
    this.hooks.switchBoat(boatById(this.save.boat));
    this.setBoat(boatById(this.save.boat));
    this.mission = undefined;
    this.result = undefined;
    this.target = PLACES.georgetown;
    this.hooks.teleportHome();
    this.phase = 'dock';
    this.port = 'georgetown';
    this.boards = {};
    this.boardAt = {};
    this.refreshBoard(true);
    this.offer = undefined;
    this.dead = false;
    this.hooks.changed();
  }

  /** The boat hit land at `speed` m/s. */
  impact(speed: number): void {
    if (speed < 1.2) return;
    if (this.loaded && this.mission) {
      const dmg = this.mission.fragility * speed * 4;
      this.condition = Math.max(0, this.condition - dmg);
      this.hooks.toast('Ouch! You ran aground. ' + this.mission.load + ' shaken up', 'bad');
    }
  }

  private nextCollision = 0;
  /** Hit another boat at `speed` m/s: a repair bill, a dent in your name and a shaken load. */
  collision(speed: number): void {
    if (speed < 0.8 || this.clock < this.nextCollision) return;
    this.nextCollision = this.clock + 3;
    const bill = Math.min(Math.round(this.save.money), Math.round(Math.min(300, 8 + 11 * speed)));
    this.save.money -= bill;
    if (speed > 3) this.save.rep = Math.max(0, this.save.rep - 1);
    let msg = `Collision! Repair bill $${bill}`;
    if (this.loaded && this.mission) {
      this.condition = Math.max(0, this.condition - this.mission.fragility * speed * 3);
      msg += `, ${this.mission.load} shaken up`;
    }
    this.persist();
    this.hooks.toast(msg, 'bad');
  }

  private scrapeToast = 0;
  /** The keel is dragging over a shallow bank (k 0..1). */
  scrape(k: number, speed: number, dt: number): void {
    if (k <= 0.02 || speed < 0.3) return;
    this.scrapeToast -= dt;
    if (this.scrapeToast <= 0 && k > 0.15) {
      this.scrapeToast = 6;
      this.hooks.toast('Shallow water! Watch your depth.', 'bad');
    }
    if (this.loaded && this.mission) {
      this.condition = Math.max(0, this.condition - this.mission.fragility * 1.1 * k * Math.min(speed, 4) * dt);
    }
  }

  update(dt: number, b: BoatState): void {
    this.clock += dt;
    const t = this.target.dock;
    this.distance = distanceBetween(b, t);
    this.bearing = Math.atan2(t.x - b.x, -(t.z - b.z));
    const here = distanceBetween(b, PLACES[this.port].dock);
    this.inZone = this.distance < DOCK_RADIUS;

    // fuel
    if (this.phase !== 'result' && this.save.fuel > 0) {
      this.save.fuel = Math.max(0, this.save.fuel - (fuelRateLPerMin(b.throttle) * this.fuelBurn * dt) / 60);
      if (!this.lowFuelWarned && this.save.fuel < this.tank * 0.2 && this.save.fuel > 0) {
        this.lowFuelWarned = true;
        this.hooks.toast('Low fuel! Keep an eye on the gauge.', 'bad');
      }
      if (this.save.fuel > this.tank * 0.3) this.lowFuelWarned = false;
      if (this.save.fuel <= 0) {
        this.dead = true;
        this.deadTimer = 0;
        this.hooks.toast('Out of fuel. Engine dead!', 'bad');
        this.hooks.changed();
      }
    }
    if (this.dead && this.phase !== 'result') {
      this.deadTimer += dt;
      if (this.deadTimer > 5 && this.phase !== 'dock') this.callTow(true);
    }

    if (this.phase === 'sailing' && this.mission) {
      const m = this.mission;
      const picking = !!m.rescue && this.stage === 'pickup';
      if (picking) {
        this.rescueLeft -= dt;
      } else {
        this.elapsed += dt;
        this.condition = Math.max(0, this.condition - damageStep(dt, m.fragility, b.slam, b.comfort) - (m.decayPerSec ?? 0) * dt);
      }
      if (this.inZone && b.speed < DOCK_MAX_SPEED) this.unload += dt;
      else this.unload = Math.max(0, this.unload - dt * 2);
      if (picking) {
        if (this.unload >= (m.rescue?.pickupSec ?? m.unloadSec)) {
          // survivors on board: now bring them home
          this.stage = 'deliver';
          this.unload = 0;
          this.elapsed = 0;
          this.condition = 100;
          this.target = PLACES[m.to];
          this.hooks.toast(`${m.load} aboard! Take them to ${this.target.name}.`, 'good');
          this.hooks.changed();
        } else if (this.rescueLeft <= 0) this.failRescue(m);
      } else if (this.condition <= 0) this.failCondition(m);
      else if (m.hazard && this.checkHazard(m, b.speed, dt)) {
        // aborted inside checkHazard
      }
      else if (this.unload >= m.unloadSec) this.complete(m);
    } else if (this.phase === 'free') {
      if (this.castOffHold && (here > BOARD_LEAVE || b.speed > 2.5)) this.castOffHold = false;
      if (!this.castOffHold && b.speed < DOCK_MAX_SPEED) {
        const p = PORTS_WITH_BOARD.find((q) => distanceBetween(b, q.dock) < DOCK_RADIUS);
        if (p) {
          this.port = p.id;
          this.phase = 'dock';
          this.refreshBoard();
          this.rollOffer();
          this.hooks.changed();
        }
      }
    } else if (this.phase === 'dock' && here > BOARD_LEAVE) {
      this.offer = undefined;
      this.phase = 'free';
      this.hooks.changed();
    }

    // periodic save of fuel while sailing
    this.lastTrack += dt;
    if (this.lastTrack > 5) {
      this.lastTrack = 0;
      this.persist();
    }
  }

  /** Dangerous cargo: returns true if the rules were broken and the job has been aborted. */
  private checkHazard(m: Mission, speed: number, dt: number): boolean {
    const h = m.hazard!;
    if (this.condition < h.minCondition) {
      this.abortHazard(`${m.conditionLabel} fell below ${h.minCondition}%: the cargo is too dangerous to carry on.`);
      return true;
    }
    if (speed > h.maxKnots * KNOT) {
      if (this.overspeed === 0) this.hooks.toast(`Over ${h.maxKnots} kn! Dangerous cargo: slow down!`, 'bad');
      this.overspeed += dt;
      if (this.overspeed > 3) {
        this.abortHazard(`You raced with dangerous cargo (over ${h.maxKnots} kn): the harbour master called the job off.`);
        return true;
      }
    } else this.overspeed = Math.max(0, this.overspeed - dt * 2);
    return false;
  }

  private abortHazard(why: string): void {
    this.save.rep = Math.max(0, this.save.rep + HAZARD_FAIL_REP);
    this.persist();
    this.result = { ok: false, title: 'Mission aborted', pay: 0, rep: HAZARD_FAIL_REP, towed: false, lines: [why, 'No fare for this job.', `Reputation ${HAZARD_FAIL_REP}`] };
    this.phase = 'result';
    this.target = PLACES.georgetown;
    this.hooks.toast('Mission aborted!', 'bad');
    this.hooks.changed();
  }

  /** The load is ruined (condition hit 0): the job is aborted and your name takes a hit. */
  private failCondition(m: Mission): void {
    this.save.rep = Math.max(0, this.save.rep + WRECKED_REP);
    this.persist();
    const people = !!m.crew?.length;
    this.result = {
      ok: false, title: 'Job aborted', pay: 0, rep: WRECKED_REP, towed: false,
      lines: [people ? `${m.conditionLabel} hit rock bottom: your passengers demanded to be put ashore.` : `${m.load} ruined: the cargo is a write-off.`, 'No fare for this job.', `Reputation ${WRECKED_REP}`],
    };
    this.phase = 'result';
    this.target = PLACES.georgetown;
    this.mission = m;
    this.hooks.toast('Job aborted: the load is ruined!', 'bad');
    this.hooks.changed();
  }

  /** Too late: the rescue is called off and your name takes a knock. */
  private failRescue(m: Mission): void {
    const loss = -(m.rescue?.failRep ?? 5);
    this.save.rep = Math.max(0, this.save.rep + loss);
    this.persist();
    this.result = {
      ok: false, title: 'Too late', pay: 0, rep: loss, towed: false,
      lines: [`You did not reach ${this.target.name} in time.`, `Another crew picked up ${m.load.replace('rescued ', '')}.`, `Reputation ${loss}`],
    };
    this.phase = 'result';
    this.target = PLACES.georgetown;
    this.hooks.toast('Rescue aborted: too late!', 'bad');
    this.hooks.changed();
  }

  private complete(m: Mission): void {
    const p = payoutFor(m, this.condition, this.elapsed);
    const total = p.pay + p.bonus;
    this.save.money += total;
    this.save.rep = Math.max(0, Math.min(100, this.save.rep + p.rep));
    this.save.done[m.id] = (this.save.done[m.id] ?? 0) + 1;
    const bd = this.boards[missionOrigin(m)];
    if (bd) this.boards[missionOrigin(m)] = bd.filter((x) => x !== m.id);
    this.save.best[m.id] = Math.max(this.save.best[m.id] ?? 0, total);
    const lines = [
      m.rescue ? `${m.load} brought safely to ${PLACES[m.to].name}` : `${m.load} delivered to ${PLACES[m.to].name}`,
      `${m.conditionLabel}: ${p.conditionPct}%`,
      `Fare: $${p.pay}`,
    ];
    if (p.bonus) lines.push(`Speed bonus: $${p.bonus}`);
    lines.push(p.rep >= 0 ? `Reputation +${p.rep}` : `Reputation ${p.rep} (careless handling)`);
    this.persist();
    this.result = {
      ok: p.conditionPct >= 25,
      title: p.conditionPct >= 80 ? 'Perfect delivery!' : p.conditionPct >= 50 ? 'Delivered' : p.conditionPct >= 25 ? 'Delivered, but damaged' : 'Delivered... barely',
      lines, pay: total, rep: p.rep, payout: p, towed: false,
    };
    this.phase = 'result';
    this.target = PLACES.georgetown;
    this.hooks.changed();
  }

  persist(): void {
    writeSave(this.save);
  }
}

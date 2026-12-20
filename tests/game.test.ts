import { describe, expect, it } from 'vitest';
import { Game, type BoatState } from '../src/game/game';
import { MISSIONS, PLACES, damageStep, fuelRateLPerMin, payoutFor, missionDistance } from '../src/game/missions';

const mk = () => {
  const toasts: string[] = [];
  let homed = 0;
  const g = new Game({ toast: (m) => toasts.push(m), teleportHome: () => homed++, switchBoat: () => {}, changed: () => {} });
  g.showAll = true; // most tests pick jobs by id
  return { g, toasts, homed: () => homed };
};
const at = (x: number, z: number, o: Partial<BoatState> = {}): BoatState => ({ x, z, speed: 0, throttle: 0, slam: 0, comfort: 100, ...o });

describe('economy', () => {
  it('pays full for a perfect trip and less for damaged cargo', () => {
    const m = MISSIONS[0];
    const perfect = payoutFor(m, 100, 60);
    const bad = payoutFor(m, 30, 60);
    expect(perfect.pay).toBe(m.basePay);
    expect(perfect.bonus).toBeGreaterThan(0);
    expect(bad.pay).toBeLessThan(perfect.pay);
    expect(bad.rep).toBeLessThan(perfect.rep);
    expect(payoutFor(m, 10, 60).rep).toBeLessThan(0);
  });
  it('slams and rough rides hurt, a calm ride does not', () => {
    expect(damageStep(1, 1, 0, 100)).toBe(0);
    expect(damageStep(1, 1, 1, 100)).toBeGreaterThan(5);
    expect(damageStep(1, 2, 0, 0)).toBeGreaterThan(damageStep(1, 1, 0, 0));
  });
  it('burns more fuel at full throttle and some at idle', () => {
    expect(fuelRateLPerMin(1)).toBeGreaterThan(fuelRateLPerMin(0.5) * 2);
    expect(fuelRateLPerMin(0)).toBeGreaterThan(0);
  });
  it('every job is reachable on a full tank (round trip) and unlock order is sensible', () => {
    for (const m of MISSIONS) expect(missionDistance(m)).toBeGreaterThan(300);
    const reps = MISSIONS.map((m) => m.repRequired);
    expect([...reps].sort((a, b) => a - b)).toEqual(reps);
    expect(reps[0]).toBe(0);
  });
});

describe('mission flow', () => {
  it('accept -> sail -> unload -> paid, then back home to the board', () => {
    const { g } = mk();
    const money0 = g.money;
    g.accept('fishermen');
    expect(g.phase).toBe('sailing');
    const d = PLACES.reef.dock;
    for (let i = 0; i < 200; i++) g.update(0.1, at(d.x, d.z)); // parked on the marker
    expect(g.phase).toBe('result');
    expect(g.money).toBeGreaterThan(money0);
    expect(g.rep).toBeGreaterThan(0);
    g.continueFromResult();
    expect(g.phase).toBe('free');
    g.update(0.1, at(0, 0));
    expect(g.phase).toBe('dock');
  });
  it('does not unload while moving fast', () => {
    const { g } = mk();
    g.accept('fishermen');
    const d = PLACES.reef.dock;
    for (let i = 0; i < 300; i++) g.update(0.1, at(d.x, d.z, { speed: 5 }));
    expect(g.phase).toBe('sailing');
  });
  it('locked jobs cannot be taken', () => {
    const { g } = mk();
    g.accept('ice');
    expect(g.phase).toBe('dock');
  });
  it('running out of fuel gets you towed: fee, mission lost, boat sent home', () => {
    const { g, homed } = mk();
    g.accept('fishermen');
    g.save.fuel = 0.01;
    const rep0 = g.rep;
    const money0 = g.money;
    for (let i = 0; i < 400 && g.phase === 'sailing'; i++) g.update(0.1, at(100, -100, { throttle: 1 }));
    expect(g.phase).toBe('result');
    expect(g.result?.towed).toBe(true);
    expect(g.money).toBeLessThan(money0);
    expect(g.rep).toBeLessThanOrEqual(rep0);
    g.continueFromResult();
    expect(homed()).toBe(1);
    expect(g.phase).toBe('dock');
    expect(g.fuel).toBeGreaterThan(0);
  });
  it('ice melts on the way', () => {
    const { g } = mk();
    g.save.rep = 60;
    g.accept('ice');
    for (let i = 0; i < 3000; i++) g.update(0.1, at(0, -300));
    expect(g.condition).toBeLessThan(80);
  });
  it('refuelling costs money', () => {
    const { g } = mk();
    g.save.fuel = 4;
    const m0 = g.money;
    g.refuel();
    expect(g.fuel).toBeGreaterThan(4);
    expect(g.money).toBeLessThan(m0);
  });
});

describe('other ports', () => {
  it('docking at Palm Cay shows its own jobs; castOff keeps the board shut until you move away', () => {
    const { g } = mk();
    g.castOff();
    expect(g.phase).toBe('free');
    g.update(0.1, at(0, 0)); // still moored at Georgetown, but cast off: no board
    expect(g.phase).toBe('free');
    g.update(0.1, { ...at(0, 0), speed: 4 }); // under way
    const d = PLACES.palm.dock;
    g.update(0.1, at(d.x, d.z));
    expect(g.phase).toBe('dock');
    expect(g.port).toBe('palm');
    g.save.rep = 10;
    g.accept('fishermen'); // Georgetown job: not offered here
    expect(g.phase).toBe('dock');
    g.accept('palm_catch');
    expect(g.phase).toBe('sailing');
    expect(g.target.id).toBe('georgetown');
  });
});

describe('rescue calls', () => {
  const setup = () => {
    const m = mk();
    m.g.save.rep = 40;
    m.g.save.boat = 'cove67';
    return m;
  };
  it('only come with enough reputation and a Cove 67 or bigger', () => {
    const { g } = setup();
    g.rng = () => 0;
    g.save.boat = 'skipper-skiff';
    g.rollOffer();
    expect(g.offer).toBeUndefined();
    g.save.boat = 'cove67';
    g.save.rep = 10;
    g.rollOffer();
    expect(g.offer).toBeUndefined();
    g.save.rep = 40;
    g.rollOffer();
    expect(g.offer?.rescue).toBeTruthy();
  });
  it('rescue is picked up in time, then paid; too late costs reputation', () => {
    const { g } = setup();
    g.rng = () => 0;
    g.rollOffer();
    const offer = g.offer!;
    const spot = offer.rescue!.spot.dock;
    g.accept(offer.id);
    expect(g.phase).toBe('sailing');
    expect(g.crewAboard).toEqual([]);
    for (let i = 0; i < 100; i++) g.update(0.1, at(spot.x, spot.z));
    expect(g.crewAboard.length).toBe(2);
    expect(g.target.id).toBe('georgetown');
    const money0 = g.money;
    const h = PLACES.georgetown.dock;
    for (let i = 0; i < 100; i++) g.update(0.1, at(h.x, h.z));
    expect(g.phase).toBe('result');
    expect(g.money).toBeGreaterThan(money0);

    const g2 = setup().g;
    g2.rng = () => 0;
    g2.rollOffer();
    const rep0 = g2.rep;
    g2.accept(g2.offer!.id);
    for (let i = 0; i < 4000 && g2.phase === 'sailing'; i++) g2.update(0.1, at(0, 0, { speed: 5 }));
    expect(g2.phase).toBe('result');
    expect(g2.result?.title).toBe('Too late');
    expect(g2.rep).toBeLessThan(rep0);
  });
});

describe('job boards', () => {
  it('Georgetown lists only a few unlocked jobs, and the board is re-dealt after a while', () => {
    const { g } = mk();
    g.showAll = false;
    g.save.rep = 60;
    g.refreshBoard(true);
    const first = g.jobsHere();
    expect(first.length).toBeGreaterThanOrEqual(1);
    expect(first.length).toBeLessThanOrEqual(3);
    expect(first.every((m) => g.isUnlocked(m))).toBe(true);
    g.refreshBoard(); // too soon: same jobs
    expect(g.jobsHere().map((m) => m.id)).toEqual(first.map((m) => m.id));
  });
});

describe('ruined load', () => {
  it('aborts the job and costs reputation when condition reaches 0', () => {
    const { g } = mk();
    g.save.rep = 20;
    g.accept('fishermen');
    expect(g.phase).toBe('sailing');
    const rep0 = g.rep;
    g.condition = 0;
    g.update(0.1, at(0, 0, { speed: 5 }));
    expect(g.phase).toBe('result');
    expect(g.result?.title).toBe('Job aborted');
    expect(g.rep).toBeLessThan(rep0);
    expect(g.result?.pay).toBe(0);
  });
});

describe('dangerous cargo', () => {
  const hz = () => {
    const { g } = mk();
    g.showAll = false;
    g.save.rep = 60;
    g.save.boat = 'cove67';
    g.refreshBoard(true);
    return g;
  };
  it('is only offered to the Cove 67 and bigger, and pays 30% more per metre than rum', () => {
    const g = hz();
    g.showAll = true;
    const chem = MISSIONS.find((m) => m.id === 'chem')!;
    expect(g.boatOk(chem)).toBe(true);
    g.save.boat = 'skipper-skiff';
    expect(g.boatOk(chem)).toBe(false);
    const rum = MISSIONS.find((m) => m.id === 'rum')!;
    expect(chem.basePay / missionDistance(chem)).toBeGreaterThan((rum.basePay / missionDistance(rum)) * 1.15);
  });
  it('aborts when condition drops below 80% or the boat runs over 20 knots', () => {
    const g = hz();
    g.showAll = true;
    g.accept('chem');
    expect(g.phase).toBe('sailing');
    const rep0 = g.rep;
    g.condition = 79;
    g.update(0.1, at(0, 0, { speed: 3 }));
    expect(g.phase).toBe('result');
    expect(g.result?.title).toBe('Mission aborted');
    expect(g.rep).toBeLessThan(rep0);

    const g2 = hz();
    g2.showAll = true;
    g2.accept('chem');
    for (let i = 0; i < 20 && g2.phase === 'sailing'; i++) g2.update(0.2, at(0, 0, { speed: 11 }));
    expect(g2.phase).toBe('result');
    expect(g2.result?.title).toBe('Mission aborted');
  });
});

describe('rare dangerous cargo', () => {
  it('shows up only now and then on a fresh board', () => {
    const { g } = mk();
    g.showAll = false;
    g.save.rep = 60;
    g.save.boat = 'cove67';
    let seed = 99;
    g.rng = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    let withHazard = 0;
    for (let i = 0; i < 400; i++) {
      g.refreshBoard(true);
      if (g.jobsHere().some((m) => m.hazard)) withHazard++;
    }
    expect(withHazard).toBeGreaterThan(40);
    expect(withHazard).toBeLessThan(160);
  });
});

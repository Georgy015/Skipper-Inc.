import { SKIPPER_13, boatById } from '../data/boats';
import { START_MONEY } from './missions';

export interface SaveData {
  v: 1;
  money: number;
  rep: number;
  fuel: number;
  done: Record<string, number>; // mission id -> times completed
  best: Record<string, number>; // mission id -> best payout
  owned: string[]; // boat ids the player owns
  boat: string; // boat currently in use
}

const KEY = 'skipper-inc-save-v1';

export function freshSave(): SaveData {
  return { v: 1, money: START_MONEY, rep: 0, fuel: SKIPPER_13.fuelTankL, done: {}, best: {}, owned: ['skipper-skiff'], boat: 'skipper-skiff' };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return freshSave();
    const s = JSON.parse(raw) as SaveData;
    if (s?.v !== 1 || typeof s.money !== 'number' || typeof s.rep !== 'number') return freshSave();
    const base = freshSave();
    const owned = Array.isArray(s.owned) && s.owned.length ? s.owned : base.owned;
    const boat = owned.includes(s.boat) ? s.boat : base.boat;
    return { ...base, ...s, owned, boat, fuel: Math.min(boatById(boat).fuelTankL, Math.max(0, Number(s.fuel) || 0)) };
  } catch {
    return freshSave();
  }
}

export function writeSave(s: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode / quota: progress just won't persist */
  }
}

/** Forget all progress (used by the "new game" button). */
export function wipeSave(): void {
  try {
    localStorage.setItem(KEY, '');
  } catch {
    /* ignore */
  }
}

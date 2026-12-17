import { START_MONEY } from './missions';

export interface SaveData {
  v: 1;
  money: number;
  rep: number;
  fuel: number;
  done: Record<string, number>; // mission id -> times completed
  best: Record<string, number>; // mission id -> best payout
}

const KEY = 'skipper-inc-save-v1';

export function freshSave(tank: number): SaveData {
  return { v: 1, money: START_MONEY, rep: 0, fuel: tank, done: {}, best: {} };
}

export function loadSave(tank: number): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return freshSave(tank);
    const s = JSON.parse(raw) as SaveData;
    if (s?.v !== 1 || typeof s.money !== 'number' || typeof s.rep !== 'number') return freshSave(tank);
    return { ...freshSave(tank), ...s, fuel: Math.min(tank, Math.max(0, Number(s.fuel) || 0)) };
  } catch {
    return freshSave(tank);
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

import { GATES, crossing } from './course.ts';

export interface Lap { time: number; splits: number[] }
export type RaceEvent = { kind: 'gate' | 'start' | 'lap' | 'clip'; gate: number; delta: number | null; best?: boolean };

/** Gate order, lap time and splits. The clock starts at the first gate. */
export class Race {
  /** Gate to fly through next. */
  next = 0;
  /** Seconds since gate 1, or null before it. */
  time: number | null = null;
  laps = 0;
  last: number | null = null;
  best: Lap | null;
  private splits: number[] = [];

  constructor(best: Lap | null = null) { this.best = best; }

  restart(): void {
    this.next = 0;
    this.time = null;
    this.splits = [];
  }

  /** The gate passed last, to come back to after a crash. */
  get previous(): number { return this.time === null ? -1 : (this.next + GATES.length - 1) % GATES.length; }

  step(before: ArrayLike<number>, now: ArrayLike<number>, dt: number): RaceEvent | null {
    const gate = this.next, hit = crossing(GATES[gate], before, now);
    if (!hit?.through) {
      if (this.time !== null) this.time += dt;
      return hit ? { kind: 'clip', gate, delta: null } : null;
    }
    this.next = (gate + 1) % GATES.length;
    const early = hit.at * dt, late = dt - early;
    if (this.time === null) {
      this.time = late;
      return { kind: 'start', gate, delta: null };
    }
    const at = this.time + early;
    if (gate === 0) {
      const delta = this.best ? at - this.best.time : null, best = delta === null || delta < 0;
      if (best) this.best = { time: at, splits: this.splits };
      this.last = at;
      this.laps++;
      this.splits = [];
      this.time = late;
      return { kind: 'lap', gate, delta, best };
    }
    this.splits[gate - 1] = at;
    this.time = at + late;
    return { kind: 'gate', gate, delta: this.best ? at - this.best.splits[gate - 1] : null };
  }
}

const KEY = 'swarm-command-best-lap';

export function loadBest(): Lap | null {
  try {
    const lap = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Lap | null;
    return lap && Number.isFinite(lap.time) && lap.splits?.length === GATES.length - 1 && lap.splits.every(Number.isFinite) ? lap : null;
  } catch { return null; }
}

export function saveBest(lap: Lap): void {
  try { localStorage.setItem(KEY, JSON.stringify(lap)); } catch { /* Private mode: the record lasts for this visit. */ }
}

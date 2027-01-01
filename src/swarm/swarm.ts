import type { Formation } from '../formations/formation.ts';
import { assignment } from './assign.ts';
import { Avoidance, CONTACT } from './avoid.ts';
import { G, limit, spin, steer, up, type Vec } from './dynamics.ts';

export const STEP = 1 / 120;
export const MAX_THRUST = 2.5 * G;
export const MAX_TILT = (60 * Math.PI) / 180;
export const MAX_SPEED = 22;
export const PAD_TOP = 1.2;
export const PAD_PITCH = 1.2;

const KP = 5;
const KD = 4.4;
/** Seconds to learn the push of the wind from the accelerometer, so the formation leans into it without drifting. */
const LEARN = 0.5;
const DRAG = 0.26;
const CRUISE_SPEED = 19;
const CRUISE_ACCEL = 10;
/** How long old motion carries on into a new path. */
const CARRY = 0.45;
/** After a failure the others redraw more slowly, because wrecks fall between them. */
const CAUTION = 2;
/** The same for a new figure while the last one is still forming: the fleet has moved on since the plan was made. */
const REPLAN = 1.4;
const SPIN_UP = 3;
/** Time the airframe needs to tilt; the path asks for acceleration this much early. */
const TILT_LAG = 0.16;
const PILOT_ROOM = 2.6;

const ease = (t: number): number => t * t * (3 - 2 * t);

export const PARKED = 0, FLYING = 1, FALLING = 2, DOWN = 3;

export interface Pilot { p: Vec; v: Vec }
/** Builds a formation for any number of drones, so that survivors can redraw the whole figure. */
export type Design = (n: number) => Formation;

interface Plan { formation: Formation; drones: number[]; goals: Float32Array; angles: number[]; work: Generator<void, Int32Array>; pace: number }

export class Swarm {
  readonly n: number;
  readonly pos: Float32Array;
  readonly vel: Float32Array;
  readonly quat: Float32Array;
  readonly rate: Float32Array;
  readonly thrust: Float32Array;
  readonly state: Uint8Array;
  /** Target index in `formation`, or -1. */
  readonly slot: Int32Array;
  formation: Formation | null = null;
  time = 0;
  /** Seconds into the current morph, and its length. */
  morphTime = 0;
  morphLength = 0;
  /** Steady wind in m/s. */
  readonly wind: Vec = [0, 0, 0];
  pilot: Pilot | null = null;
  pilotHits = 0;

  private readonly avoidance: Avoidance;
  readonly flying: Uint8Array;
  readonly steering: Uint8Array;
  private readonly learned: Float32Array;
  private readonly from: Float32Array;
  private readonly carry: Float32Array;
  private design: Design | null = null;
  private plan: Plan | null = null;
  private angles: number[] = [];
  private turning = 0;
  private gustLeft = 0;
  private ticks = 0;
  private hitting = false;
  private readonly p: Vec = [0, 0, 0];
  private readonly v: Vec = [0, 0, 0];
  private readonly a: Vec = [0, 0, 0];
  private readonly axis: Vec = [0, 1, 0];
  private readonly random: () => number;

  constructor(n: number, random: () => number = Math.random) {
    this.n = n;
    this.random = random;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.quat = new Float32Array(n * 4);
    this.rate = new Float32Array(n * 3);
    this.thrust = new Float32Array(n);
    this.state = new Uint8Array(n);
    this.slot = new Int32Array(n).fill(-1);
    this.learned = new Float32Array(n * 3);
    this.from = new Float32Array(n * 3);
    this.carry = new Float32Array(n * 3);
    this.flying = new Uint8Array(n);
    this.steering = new Uint8Array(n);
    this.avoidance = new Avoidance(n);
    for (let i = 0; i < n; i++) this.park(i);
  }

  get alive(): number {
    let k = 0;
    for (const s of this.state) if (s === PARKED || s === FLYING) k++;
    return k;
  }
  get collisions(): number { return this.avoidance.collisions; }
  /** Smallest distance between two flying drones within 10 m of each other, else Infinity. */
  get separation(): number { return this.avoidance.nearest; }
  get planning(): boolean { return this.plan !== null; }
  get morphing(): boolean { return this.plan !== null || this.morphTime < this.morphLength; }
  get gusting(): boolean { return this.gustLeft > 0; }

  private park(i: number): void {
    const side = Math.ceil(Math.sqrt(this.n));
    this.pos[i * 3] = ((i % side) - (side - 1) / 2) * PAD_PITCH;
    this.pos[i * 3 + 1] = PAD_TOP + 0.15;
    this.pos[i * 3 + 2] = (Math.floor(i / side) - (side - 1) / 2) * PAD_PITCH;
    this.vel.fill(0, i * 3, i * 3 + 3);
    this.rate.fill(0, i * 3, i * 3 + 3);
    this.learned.fill(0, i * 3, i * 3 + 3);
    this.quat.set([0, 0, 0, 1], i * 4);
    this.thrust[i] = 0;
    this.state[i] = PARKED;
    this.slot[i] = -1;
  }

  /** Starts a morph. The assignment is solved over the next frames by `think`. */
  morph(design: Design, keepAngles = false, pace = 1): void {
    this.design = design;
    const drones: number[] = [];
    for (let i = 0; i < this.n; i++) if (this.state[i] === PARKED || this.state[i] === FLYING) drones.push(i);
    if (!drones.length) { this.plan = null; return; }
    const formation = design(drones.length);
    const angles = formation.spins.map((_, k) => (keepAngles ? this.angles[k] ?? 0 : 0));
    const goals = new Float32Array(drones.length * 3);
    for (let j = 0; j < drones.length; j++) {
      place(formation, j, angles, this.p);
      goals.set(this.p, j * 3);
    }
    const from = new Float32Array(drones.length * 3);
    // Plan from where each drone can stop, not from where it is.
    drones.forEach((i, k) => { for (let c = 0; c < 3; c++) from[k * 3 + c] = this.pos[i * 3 + c] + this.vel[i * 3 + c] * CARRY; });
    this.plan = { formation, drones, goals, angles, work: assignment(from, goals), pace };
  }

  /** Works on a pending assignment for at most `budget` milliseconds. */
  think(budget = Infinity): void {
    const { plan } = this;
    if (!plan) return;
    const end = performance.now() + budget;
    do {
      const step = plan.work.next();
      if (step.done) { this.begin(plan, step.value); return; }
    } while (performance.now() < end);
  }

  private begin({ formation, drones, goals, angles, pace }: Plan, target: Int32Array): void {
    this.plan = null;
    this.formation = formation;
    this.angles = angles;
    this.turning = 0;
    let far = 0;
    drones.forEach((i, k) => {
      // A drone that failed while the plan was made leaves a hole; `fail` has already asked for a new plan then.
      const o = i * 3, t = target[k] * 3;
      this.slot[i] = target[k];
      this.state[i] = FLYING;
      for (let c = 0; c < 3; c++) { this.from[o + c] = this.pos[o + c]; this.carry[o + c] = this.vel[o + c]; }
      far = Math.max(far, Math.hypot(goals[t] - this.pos[o], goals[t + 1] - this.pos[o + 1], goals[t + 2] - this.pos[o + 2]));
    });
    const slow = Math.max(pace, this.morphTime < this.morphLength ? REPLAN : 1);
    this.morphTime = 0;
    // Everyone flies for the same time; the factors are the peak speed and acceleration of the blend below.
    this.morphLength = slow * Math.max(1.6, (1.875 * far) / CRUISE_SPEED, Math.sqrt((5.774 * far) / CRUISE_ACCEL));
  }

  /** Cuts the motors of a share of the flying drones and lets the others redraw the figure. */
  fail(share: number): number {
    const up: number[] = [];
    for (let i = 0; i < this.n; i++) if (this.state[i] === FLYING) up.push(i);
    const count = Math.min(Math.round(this.n * share), up.length);
    for (let k = 0; k < count; k++) {
      const pick = k + Math.floor(this.random() * (up.length - k));
      [up[k], up[pick]] = [up[pick], up[k]];
      const i = up[k];
      this.state[i] = FALLING;
      this.slot[i] = -1;
      for (let c = 0; c < 3; c++) this.rate[i * 3 + c] = (this.random() - 0.5) * 16;
    }
    for (let k = 0; k < count; k++) this.eject(up[k]);
    if (count && this.design) this.morph(this.design, true, CAUTION);
    return count;
  }

  /** Spends the last charge on a hop to the side with the most room, so that the drone falls past the others and not through them. */
  private eject(i: number): void {
    const { pos, vel } = this, o = i * 3, HOP = 11, RISE = 2, SIDES = 16;
    let best = 0, widest = -1;
    for (let side = 0; side < SIDES; side++) {
      const vx = HOP * Math.cos((side / SIDES) * 2 * Math.PI), vz = HOP * Math.sin((side / SIDES) * 2 * Math.PI);
      let room = Infinity;
      for (let t = 0.1; t < 2 && room > widest; t += 0.1) {
        const slide = (1 - Math.exp(-DRAG * t)) / DRAG, others = CARRY * (1 - Math.exp(-t / CARRY));
        const x = pos[o] + (vel[o] + vx) * slide, y = pos[o + 1] + (vel[o + 1] + RISE) * t - (G / 2) * t * t, z = pos[o + 2] + (vel[o + 2] + vz) * slide;
        for (let j = 0; j < this.n; j++) {
          if (this.state[j] !== FLYING) continue;
          const b = j * 3;
          room = Math.min(room, (pos[b] + vel[b] * others - x) ** 2 + (pos[b + 1] + vel[b + 1] * others - y) ** 2 + (pos[b + 2] + vel[b + 2] * others - z) ** 2);
        }
      }
      if (room > widest) { widest = room; best = side; }
    }
    vel[o] += HOP * Math.cos((best / SIDES) * 2 * Math.PI);
    vel[o + 1] += RISE;
    vel[o + 2] += HOP * Math.sin((best / SIDES) * 2 * Math.PI);
  }

  /** Replaces every lost drone with a fresh one from the pad. */
  relaunch(): number {
    let count = 0;
    for (let i = 0; i < this.n; i++) if (this.state[i] >= FALLING) { this.park(i); count++; }
    if (count && this.design) this.morph(this.design, true);
    return count;
  }

  gust(seconds = 5): void { this.gustLeft = seconds; }

  /** Wind at a point: the steady part, plus gusts that roll through the formation. */
  windAt(x: number, y: number, z: number, out: Vec): Vec {
    const { wind, time: t } = this;
    const blow = this.gustLeft > 0 ? Math.min(1, this.gustLeft / 1.2, (5 - Math.min(this.gustLeft, 5)) / 0.35 + 0.05) : 0;
    const steady = Math.hypot(wind[0], wind[2]);
    const rough = steady * 0.12 + blow * 4;
    const n1 = Math.sin(x * 0.06 - t * 2.1 + z * 0.03) + 0.6 * Math.sin(x * 0.13 + y * 0.11 - t * 3.7);
    const n2 = Math.sin(z * 0.07 + y * 0.05 - t * 2.6) + 0.6 * Math.sin(x * 0.09 - z * 0.12 + t * 3.1);
    out[0] = wind[0] + blow * 15 + rough * n1;
    out[1] = rough * 0.3 * n2;
    out[2] = wind[2] + blow * 3 + rough * 0.7 * n2;
    return out;
  }

  /** Where drone i should be now, with its velocity and acceleration. */
  reference(i: number, p: Vec, v: Vec, a: Vec): void {
    const f = this.formation!, j = this.slot[i], o = i * 3;
    place(f, j, this.angles, p);
    if (this.morphTime >= this.morphLength) {
      const s = f.spins[f.group[j]];
      if (!s) { v[0] = v[1] = v[2] = a[0] = a[1] = a[2] = 0; return; }
      const w = s.rate * ease(this.turning), gain = (s.rate * 6 * this.turning * (1 - this.turning)) / SPIN_UP, [kx, ky, kz] = s.axis;
      const x = p[0], y = p[1] - f.height, z = p[2];
      v[0] = w * (ky * z - kz * y); v[1] = w * (kz * x - kx * z); v[2] = w * (kx * y - ky * x);
      a[0] = w * (ky * v[2] - kz * v[1]); a[1] = w * (kz * v[0] - kx * v[2]); a[2] = w * (kx * v[1] - ky * v[0]);
      a[0] += gain * (ky * z - kz * y); a[1] += gain * (kz * x - kx * z); a[2] += gain * (kx * y - ky * x);
      return;
    }
    const T = this.morphLength, t = this.morphTime, u = t / T;
    const s = u * u * u * (10 + u * (6 * u - 15));
    const s1 = (30 * u * u * (1 - u) * (1 - u)) / T;
    const early = Math.min(1, (t + TILT_LAG) / T);
    const s2 = (60 * early * (1 - early) * (1 - 2 * early)) / (T * T);
    const e = Math.exp(-t / CARRY), slide = CARRY * (1 - e);
    for (let c = 0; c < 3; c++) {
      const way = p[c] - this.from[o + c], k = this.carry[o + c];
      p[c] = this.from[o + c] + way * s + k * slide * (1 - s);
      v[c] = way * s1 + k * (e * (1 - s) - slide * s1);
      a[c] = way * s2 + k * ((-e / CARRY) * (1 - s) - 2 * e * s1 - slide * s2);
    }
  }

  step(): void {
    const dt = STEP, { n, pos, vel, state, p, v, a, axis } = this;
    this.time += dt;
    this.gustLeft = Math.max(0, this.gustLeft - dt);
    if (this.formation) {
      if (this.morphTime < this.morphLength) this.morphTime += dt;
      else {
        this.turning = Math.min(1, this.turning + dt / SPIN_UP);
        this.formation.spins.forEach((s, k) => { this.angles[k] += s.rate * ease(this.turning) * dt; });
      }
    }
    // Neighbours change slowly; half the rate is enough.
    if (this.ticks++ % 2 === 0) {
      for (let i = 0; i < n; i++) {
        this.steering[i] = state[i] === FLYING ? 1 : 0;
        this.flying[i] = state[i] === FLYING || state[i] === FALLING ? 1 : 0;
      }
      this.avoidance.update(pos, vel, this);
      if (this.pilot) this.meetPilot(this.pilot);
      this.avoidance.clamp();
    }
    const tan = Math.tan(MAX_TILT), avoid = this.avoidance.accel;
    const wind: Vec = [0, 0, 0], f: Vec = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const o = i * 3, q = i * 4;
      if (state[i] === PARKED || state[i] === DOWN) continue;
      this.windAt(pos[o], pos[o + 1], pos[o + 2], wind);
      if (state[i] === FALLING) {
        this.thrust[i] = 0;
        spin(this.quat, q, this.rate[o], this.rate[o + 1], this.rate[o + 2], dt);
        for (let c = 0; c < 3; c++) {
          vel[o + c] += (DRAG * (wind[c] - vel[o + c]) - (c === 1 ? G : 0)) * dt;
          pos[o + c] += vel[o + c] * dt;
        }
        const half = (Math.ceil(Math.sqrt(n)) * PAD_PITCH) / 2 + 2;
        const floor = Math.abs(pos[o]) < half && Math.abs(pos[o + 2]) < half ? PAD_TOP + 0.15 : 0.1;
        if (pos[o + 1] < floor) {
          pos[o + 1] = floor;
          state[i] = DOWN;
          vel.fill(0, o, o + 3);
          this.rate.fill(0, o, o + 3);
        }
        continue;
      }
      this.reference(i, p, v, a);
      for (let c = 0; c < 3; c++) {
        const miss = p[c] - pos[o + c], slow = v[c] - vel[o + c];
        f[c] = a[c] + KP * miss + KD * slow + DRAG * v[c] - this.learned[o + c] + avoid[o + c];
      }
      if (pos[o + 1] < PAD_TOP + 0.3 && vel[1] < 0) f[1] += 6;
      f[1] += G;
      limit(f, tan, MAX_THRUST);
      const T = this.thrust[i] = steer(this.quat, q, this.rate, o, f, 0, this.thrust[i], MAX_THRUST, dt);
      up(axis, this.quat, q);
      for (let c = 0; c < 3; c++) {
        const felt = DRAG * (wind[c] - vel[o + c]);
        // What is left after thrust and the drag expected in still air.
        this.learned[o + c] += ((felt + DRAG * vel[o + c] - this.learned[o + c]) * dt) / LEARN;
        vel[o + c] += (axis[c] * T - (c === 1 ? G : 0) + felt) * dt;
      }
      const speed = Math.hypot(vel[o], vel[o + 1], vel[o + 2]);
      const k = speed > MAX_SPEED ? MAX_SPEED / speed : 1;
      for (let c = 0; c < 3; c++) { vel[o + c] *= k; pos[o + c] += vel[o + c] * dt; }
      // Skids on the pad until the rotors carry the weight.
      if (pos[o + 1] < 0.3) { pos[o + 1] = 0.3; vel[o + 1] = Math.max(0, vel[o + 1]); }
    }
  }

  private meetPilot(pilot: Pilot): void {
    this.avoidance.yieldTo(this.pos, this.vel, this.steering, pilot.p, pilot.v, PILOT_ROOM);
    let hit = false;
    for (let i = 0; i < this.n && !hit; i++) {
      const o = i * 3;
      hit = this.steering[i] === 1 && Math.hypot(this.pos[o] - pilot.p[0], this.pos[o + 1] - pilot.p[1], this.pos[o + 2] - pilot.p[2]) < CONTACT;
    }
    if (hit && !this.hitting) this.pilotHits++;
    this.hitting = hit;
  }

  /** Distance from drone i to its final place, not to the moving reference. */
  miss(i: number): number {
    if (this.state[i] !== FLYING || !this.formation) return Infinity;
    place(this.formation, this.slot[i], this.angles, this.p);
    return Math.hypot(this.pos[i * 3] - this.p[0], this.pos[i * 3 + 1] - this.p[1], this.pos[i * 3 + 2] - this.p[2]);
  }

  /** Share of working drones within half a metre of their place. */
  convergence(): number {
    const alive = this.alive;
    let k = 0;
    if (!this.plan) for (let i = 0; i < this.n; i++) if (this.miss(i) < 0.5) k++;
    return alive ? k / alive : 0;
  }

  /** Mean thrust of the flying drones as a share of the maximum. */
  meanThrust(): number {
    let sum = 0, k = 0;
    for (let i = 0; i < this.n; i++) if (this.state[i] === FLYING) { sum += this.thrust[i]; k++; }
    return k ? sum / k / MAX_THRUST : 0;
  }

  meanSpeed(): number {
    let sum = 0, k = 0;
    for (let i = 0; i < this.n; i++) if (this.state[i] === FLYING) { sum += Math.hypot(this.vel[i * 3], this.vel[i * 3 + 1], this.vel[i * 3 + 2]); k++; }
    return k ? sum / k : 0;
  }
}

/** World position of target j with its group turned by `angles`. */
export function place(f: Formation, j: number, angles: readonly number[], out: Vec): void {
  const x = f.pos[j * 3], y = f.pos[j * 3 + 1], z = f.pos[j * 3 + 2];
  const s = f.spins[f.group[j]];
  if (!s) { out[0] = x; out[1] = y + f.height; out[2] = z; return; }
  const angle = angles[f.group[j]], c = Math.cos(angle), d = Math.sin(angle), [kx, ky, kz] = s.axis;
  const along = (kx * x + ky * y + kz * z) * (1 - c);
  out[0] = x * c + (ky * z - kz * y) * d + kx * along;
  out[1] = y * c + (kz * x - kx * z) * d + ky * along + f.height;
  out[2] = z * c + (kx * y - ky * x) * d + kz * along;
}

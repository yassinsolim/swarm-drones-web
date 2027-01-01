import { G, limit, steer, up, type Vec } from '../swarm/dynamics.ts';
import { GATES, START } from './course.ts';

export interface Sticks {
  /** Forward is 1. */
  pitch: number;
  /** Right is 1. */
  roll: number;
  /** Turn right is 1. */
  yaw: number;
  /** Up is 1. */
  climb: number;
  boost: boolean;
}

const MAX_THRUST = 4.2 * G;
const TILT = (50 * Math.PI) / 180;
const BOOST_TILT = (63 * Math.PI) / 180;
const DRAG = 0.1;
const DRAG2 = 0.012;
const TURN = 2.3;
const CLIMB = 13;
const BAY = 190;
const CEILING = 130;

/** The race drone: angle mode with height hold, on the same attitude loop as the swarm. */
export class Pilot {
  readonly p: Vec = [...START];
  readonly v: Vec = [0, 0, 0];
  readonly q = [0, 0, 0, 1];
  readonly rate = [0, 0, 0];
  /** Heading in radians; 0 looks along -z, positive turns left. */
  yaw = 0;
  /** Where the camera looks, up is positive. Forward flight follows it. */
  look = 0;
  thrust = G;
  private readonly axis: Vec = [0, 1, 0];

  get speed(): number { return Math.hypot(...this.v); }

  /** Hovers behind a gate, or at the start line for -1. */
  reset(gate = -1): void {
    const g = GATES[gate];
    const from = g ? [g.p[0] - g.dir[0] * 14, g.p[1] - g.dir[1] * 14, g.p[2] - g.dir[2] * 14] : START;
    for (let c = 0; c < 3; c++) { this.p[c] = from[c]; this.v[c] = 0; this.rate[c] = 0; }
    this.yaw = g ? Math.atan2(-g.dir[0], -g.dir[2]) : 0;
    this.look = 0;
    this.q.splice(0, 4, 0, Math.sin(this.yaw / 2), 0, Math.cos(this.yaw / 2));
    this.thrust = G;
  }

  step(sticks: Sticks, dt: number): void {
    const { p, v, axis } = this;
    this.yaw -= sticks.yaw * TURN * dt;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = -fz, rz = fx;
    const tan = Math.tan(sticks.boost ? BOOST_TILT : TILT);
    const along = v[0] * fx + v[2] * fz, aside = v[0] * rx + v[2] * rz;
    // A centred stick brakes; a turn carries the speed along instead of sliding.
    const reach = G * tan, clamp = (a: number): number => Math.min(Math.max(a, -reach), reach);
    const ahead = sticks.pitch ? sticks.pitch * reach : clamp(-1.3 * along);
    const right = sticks.roll ? sticks.roll * reach * 0.8 - 0.5 * aside : clamp(-2.2 * aside);
    const rise = sticks.climb * CLIMB + Math.max(0, along) * Math.tan(this.look);
    const drag = DRAG + DRAG2 * this.speed;
    const f: Vec = [fx * ahead + rx * right, G + Math.min(Math.max(5 * (rise - v[1]), -8), 20), fz * ahead + rz * right];
    // Near the edge of the bay the wind from the sea pushes back.
    const out = Math.hypot(p[0], p[2]);
    if (out > BAY) { const k = -(out - BAY) * 2 / out; f[0] += p[0] * k; f[2] += p[2] * k; }
    limit(f, tan * 1.15, MAX_THRUST);
    this.thrust = steer(this.q, 0, this.rate, 0, f, this.yaw, this.thrust, MAX_THRUST, dt);
    up(axis, this.q, 0);
    for (let c = 0; c < 3; c++) {
      v[c] += (axis[c] * this.thrust - (c === 1 ? G : 0) - drag * v[c]) * dt;
      p[c] += v[c] * dt;
    }
    if (p[1] < 1) { p[1] = 1; v[1] = Math.abs(v[1]) * 0.3; }
    if (p[1] > CEILING) { p[1] = CEILING; v[1] = Math.min(0, v[1]); }
  }

  /** Bounces off a gate frame. */
  clip(): void { for (let c = 0; c < 3; c++) this.v[c] *= -0.35; }
}

import type { Sticks } from '../fpv/pilot.ts';
import { GATES } from '../fpv/course.ts';

export interface Seen { p: ArrayLike<number>; v: ArrayLike<number>; yaw: number }

/** Flies a human-like line: looks at a point before the gate until lined up, then at one behind it. */
export function autopilot({ p, v, yaw }: Seen, next: number): Sticks {
  const { p: g, dir } = GATES[next];
  const before = (p[0] - g[0]) * dir[0] + (p[1] - g[1]) * dir[1] + (p[2] - g[2]) * dir[2];
  const flat = Math.hypot(p[0] - g[0], p[2] - g[2]);
  // Aim ahead of the gate from far away, and come round again after missing it.
  const lead = before > 0 ? -22 : Math.max(-flat * 0.35, -16) + 4;
  const t = [g[0] + dir[0] * lead, g[1] + dir[1] * lead, g[2] + dir[2] * lead];
  const dx = t[0] - p[0], dz = t[2] - p[2], far = Math.hypot(dx, dz);
  let turn = Math.atan2(-dx, -dz) - yaw;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const time = Math.max(far / Math.max(Math.hypot(v[0], v[2]), 6), 0.4);
  const rise = (t[1] - p[1]) / time;
  const speed = Math.hypot(v[0], v[2]), fast = Math.abs(turn) > 0.6 ? 9 : 24;
  return {
    pitch: speed < fast ? 1 : 0, roll: 0, boost: false,
    yaw: Math.min(Math.max(-turn * 2.2, -1), 1), climb: Math.min(Math.max(rise / 13, -1), 1),
  };
}

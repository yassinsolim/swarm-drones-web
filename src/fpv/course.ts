import type { Vec } from '../swarm/dynamics.ts';

/** Inner and outer radius of a gate, metres. */
export const GATE_IN = 4.2;
export const GATE_OUT = 5.2;

export interface Gate { p: Vec; /** Unit vector through the gate, in race direction. */ dir: Vec }

/** One lap around and through the light show, which hangs over the origin. */
const SPOTS: Vec[] = [
  [0, 16, 74], [0, 22, 42], [3, 32, 6], [-14, 42, -32], [-46, 46, -48], [-74, 36, -20],
  [-66, 24, 22], [-32, 30, 40], [6, 46, 22], [44, 48, -16], [80, 34, 12], [56, 20, 84],
];

export const GATES: Gate[] = SPOTS.map((p, i) => {
  const a = SPOTS[(i + SPOTS.length - 1) % SPOTS.length], b = SPOTS[(i + 1) % SPOTS.length];
  // The first two stand square to the start run.
  const d: Vec = i < 2 ? [0, 0, -1] : [b[0] - a[0], (b[1] - a[1]) * 0.5, b[2] - a[2]];
  const l = Math.hypot(...d);
  return { p, dir: [d[0] / l, d[1] / l, d[2] / l] };
});

export const START: Vec = [0, 16, 108];

/** How the step from a to b meets a gate. `at` is the share of the step before the plane. */
export function crossing(gate: Gate, a: ArrayLike<number>, b: ArrayLike<number>): { through: boolean; at: number } | null {
  const { p, dir } = gate;
  const da = (a[0] - p[0]) * dir[0] + (a[1] - p[1]) * dir[1] + (a[2] - p[2]) * dir[2];
  const db = (b[0] - p[0]) * dir[0] + (b[1] - p[1]) * dir[1] + (b[2] - p[2]) * dir[2];
  if (da > 0 || db <= 0) return null;
  const at = da / (da - db);
  const r = Math.hypot(a[0] + (b[0] - a[0]) * at - p[0], a[1] + (b[1] - a[1]) * at - p[1], a[2] + (b[2] - a[2]) * at - p[2]);
  return r > GATE_OUT ? null : { through: r < GATE_IN, at };
}

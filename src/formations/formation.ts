import type { Vec } from '../swarm/dynamics.ts';

export type Rgb = [number, number, number];

/** Steady light, flickering flame, or the slow flash of a navigation light. */
export const STEADY = 0, FLAME = 1, FLASH = 2;

export interface Spin { axis: Vec; rate: number }

/** Targets for exactly `n` drones, in metres around the centre of the figure. */
export interface Formation {
  n: number;
  pos: Float32Array;
  /** Linear RGB. */
  color: Float32Array;
  effect: Uint8Array;
  /** Index into `spins`; a group outside the list stands still. */
  group: Uint8Array;
  spins: Spin[];
  /** Height of the centre above the water. */
  height: number;
  /** Half extents seen from the front, including any turning. */
  half: [number, number];
}

/** Closest that two targets may be, in metres. */
export const SPACING = 1.4;
const CLEARANCE = 15;

export function formation(points: { p: Vec; color: Rgb; effect: number; group: number }[], spins: Spin[]): Formation {
  const n = points.length;
  const f: Formation = {
    n, pos: new Float32Array(n * 3), color: new Float32Array(n * 3), effect: new Uint8Array(n), group: new Uint8Array(n),
    spins, height: 0, half: [0, 0],
  };
  let low = 0;
  points.forEach(({ p, color, effect, group }, i) => {
    f.pos.set(p, i * 3);
    f.color.set(color, i * 3);
    f.effect[i] = effect;
    f.group[i] = group;
    const s = spins[group];
    let x = Math.abs(p[0]), y = Math.abs(p[1]), down = -p[1];
    if (s) {
      // The circle this point turns on.
      const [kx, ky, kz] = s.axis, along = kx * p[0] + ky * p[1] + kz * p[2];
      const r = Math.sqrt(Math.max(0, p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - along * along));
      x = Math.abs(along * kx) + r * Math.sqrt(1 - kx * kx);
      y = Math.abs(along * ky) + r * Math.sqrt(1 - ky * ky);
      down = -along * ky + r * Math.sqrt(1 - ky * ky);
    }
    f.half[0] = Math.max(f.half[0], x);
    f.half[1] = Math.max(f.half[1], y);
    low = Math.max(low, down);
  });
  f.height = low + CLEARANCE;
  return f;
}

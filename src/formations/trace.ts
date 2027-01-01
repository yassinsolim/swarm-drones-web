import type { Vec } from '../swarm/dynamics.ts';
import { SPACING, STEADY, formation, type Formation, type Rgb, type Spin } from './formation.ts';

/** A line of light. Earlier strokes win where two cross. */
export interface Stroke {
  points: Vec[];
  closed?: boolean;
  color: Rgb | ((along: number, p: Vec) => Rgb);
  effect?: number;
  group?: number;
}

/** Points of a stroke may come this much closer to another stroke than the spacing along one. */
const TIGHT = 0.92;
/** Smallest radius of a figure drawn by 512 drones. */
const SIZE = 30;

export function arc(steps: number, at: (t: number) => Vec): Vec[] {
  return Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
}

/**
 * Spreads exactly n drones evenly along the strokes and scales the figure so that the closest two are at least SPACING apart.
 * `turn` is applied to the finished points, `spins` are in the turned frame.
 */
export function trace(strokes: Stroke[], n: number, spins: Spin[] = [], turn: (p: Vec) => Vec = (p) => p): Formation {
  const lines = strokes.map((stroke) => {
    const points = stroke.closed ? [...stroke.points, stroke.points[0]] : stroke.points;
    const sum = [0];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      sum.push(sum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    }
    return { stroke, points, sum, length: sum[sum.length - 1] };
  });
  const total = lines.reduce((s, l) => s + l.length, 0);
  let gap = (total / n) * 1.3;
  let placed: { p: Vec; color: Rgb; effect: number; group: number }[] = [];
  // Coarse steps down to the first gap that is small enough, then one coarse step back and fine ones.
  const fit = (shrink: number): void => {
    do {
      gap *= shrink;
      placed = [];
      const close = (gap * TIGHT) ** 2;
      for (const { stroke, points, sum, length } of lines) {
        const parts = Math.max(1, Math.floor(length / gap + 0.1));
        const last = stroke.closed ? parts - 1 : parts;
        for (let k = 0, at = 1; k <= last; k++) {
          const d = (k / parts) * length;
          while (at < sum.length - 1 && sum[at] < d) at++;
          const [a, b] = [points[at - 1], points[at]];
          const t = Math.min(1, (d - sum[at - 1]) / (sum[at] - sum[at - 1] || 1));
          const p: Vec = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
          if (placed.some(({ p: o }) => (o[0] - p[0]) ** 2 + (o[1] - p[1]) ** 2 + (o[2] - p[2]) ** 2 < close)) continue;
          const color = typeof stroke.color === 'function' ? stroke.color(k / parts, p) : stroke.color;
          placed.push({ p, color, effect: stroke.effect ?? STEADY, group: stroke.group ?? 0 });
        }
      }
    } while (placed.length < n);
  };
  fit(0.95);
  gap /= 0.95;
  fit(0.995);
  placed.length = n;

  // Never below the safe spacing; figures with few lines are drawn larger than that.
  const reach = Math.max(...placed.map((o) => Math.hypot(...o.p)));
  const scale = Math.max(SPACING / (gap * TIGHT), (SIZE * (n / 512) ** 0.25) / reach);
  const points = placed.map((o) => {
    const p = turn(o.p);
    return { ...o, p: [p[0] * scale, p[1] * scale, p[2] * scale] as Vec };
  });
  return formation(points, spins);
}

export function tilt(p: Vec, aroundX: number, aroundZ: number): Vec {
  const [cx, sx, cz, sz] = [Math.cos(aroundX), Math.sin(aroundX), Math.cos(aroundZ), Math.sin(aroundZ)];
  const x = p[0] * cz - p[1] * sz, y = p[0] * sz + p[1] * cz;
  return [x, y * cx - p[2] * sx, y * sx + p[2] * cx];
}

import type { Vec } from '../swarm/dynamics.ts';
import { FLAME, FLASH, type Formation, type Rgb } from './formation.ts';
import { arc, tilt, trace, type Stroke } from './trace.ts';

const TAU = Math.PI * 2;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** The same strokes on both sides of the z = 0 plane. */
const both = (strokes: Stroke[]): Stroke[] => strokes.flatMap((s) => [s, { ...s, points: s.points.map(([x, y, z]): Vec => [x, y, -z]) }]);

const CYAN: Rgb = [0.02, 0.75, 1];
const AMBER: Rgb = [1, 0.34, 0.02];

/** F-117, drawn by hand from flat facets: x forward, z to the side. */
export function stealthJet(n: number): Formation {
  const hull: Rgb = [0.1, 0.2, 0.62], ridge: Rgb = [0.3, 0.48, 0.95];
  const nose: Vec = [10, 0, 0], canopy: Vec = [4.6, 1.9, 0], crown: Vec = [1.2, 2.3, 0], tail: Vec = [-8.4, 0.3, 0];
  const edge = (t: number): Vec => [10 - 15.2 * t, 0, 7 * t];
  const tip = edge(1), tipBack: Vec = [-7.2, 0, 6.6], notch: Vec = [-4.6, 0.1, 2.9];
  const shoulder: Vec = [1.6, 1.25, 1.9], hip: Vec = [-4.4, 0.9, 1.7];
  const strokes: Stroke[] = [
    ...both([
      { points: [nose, tip], color: CYAN },
      { points: [tip, tipBack], color: CYAN },
      { points: [tipBack, notch], color: hull },
      { points: [notch, tail], color: AMBER, effect: FLAME },
      // Ruddervators.
      { points: [[-5.2, 0.9, 0.7], [-8.9, 3.3, 2.7]], color: CYAN },
      { points: [[-8.9, 3.3, 2.7], [-10.2, 3.2, 2.9]], color: CYAN },
      { points: [[-10.2, 3.2, 2.9], [-7.6, 0.6, 0.7]], color: ridge },
      // Facets.
      { points: [nose, shoulder], color: ridge },
      { points: [canopy, shoulder], color: ridge },
      { points: [crown, shoulder], color: ridge },
      { points: [shoulder, hip], color: ridge },
      { points: [shoulder, edge(0.52)], color: hull },
      { points: [hip, notch], color: hull },
      // Afterburner.
      { points: [[-8.6, 0.2, 0.9], [-12.6, 0.1, 0.9]], color: (t) => mix(AMBER, [0.5, 0.05, 0.01], t), effect: FLAME },
      { points: [[-7.4, 0.2, 1.8], [-10.4, 0.1, 1.8]], color: (t) => mix(AMBER, [0.5, 0.05, 0.01], t), effect: FLAME },
      // Wing skin.
      ...[0.68, 0.84].map((t): Stroke => ({ points: [[edge(t)[0] - 1, 0.1, edge(t)[2]], [-5 - (t - 0.5) * 3.6, 0.1, edge(t)[2]]], color: hull })),
    ]),
    { points: [nose, canopy], color: ridge },
    { points: [canopy, crown], color: [0.9, 0.62, 0.12] },
    { points: [crown, tail], color: ridge },
    { points: [[-9, 0.2, 0], [-14, 0.1, 0]], color: (t) => mix([1, 0.5, 0.08], [0.5, 0.05, 0.01], t), effect: FLAME },
  ];
  // Nose to the left, a little up, banked to show the top.
  const turn = (p: Vec): Vec => tilt([-p[0] - 1.8, p[1], -p[2]], 0.82, -0.1);
  return trace(strokes, n, [{ axis: [0, 1, 0], rate: 0.16 }], turn);
}

export function saturn(n: number): Formation {
  const strokes: Stroke[] = [];
  const bands: Rgb[] = [[1, 0.52, 0.12], [1, 0.68, 0.28], [0.95, 0.42, 0.07]];
  const rings = [1.45, 1.66, 1.87, 2.2, 2.41];
  const LATITUDES = 11;
  for (let k = 0; k < LATITUDES; k++) {
    const lat = ((k + 1) / (LATITUDES + 1) - 0.5) * Math.PI, r = Math.cos(lat), y = Math.sin(lat) * 0.94;
    strokes.push({ points: arc(72, (t) => [r * Math.cos(t * TAU), y, r * Math.sin(t * TAU)]).slice(0, -1), closed: true, color: bands[k % 3] });
  }
  rings.forEach((r, k) => strokes.push({
    points: arc(120, (t) => [r * Math.cos(t * TAU), 0, r * Math.sin(t * TAU)]).slice(0, -1), closed: true, group: k + 1,
    color: mix([1, 0.86, 0.6], [0.55, 0.42, 0.9], k / (rings.length - 1)),
  }));
  const axis = tilt([0, 1, 0], 0.42, -0.4);
  // Each ring turns at its own orbital speed.
  return trace(strokes, n, [{ axis, rate: 0.3 }, ...rings.map((r) => ({ axis, rate: 0.55 * r ** -1.5 }))], (p) => tilt(p, 0.42, -0.4));
}

export function helix(n: number): Formation {
  const TURNS = 2.1, LONG = 6.8, RUNGS = 21;
  const at = (t: number, phase: number, r = 1): Vec => [r * Math.cos(t * TURNS * TAU + phase), (t - 0.5) * LONG, r * Math.sin(t * TURNS * TAU + phase)];
  const pairs: [Rgb, Rgb][] = [[[0.05, 0.5, 1], [1, 0.62, 0.05]], [[1, 0.62, 0.05], [0.05, 0.5, 1]], [[0.9, 0.95, 1], [1, 0.14, 0.06]]];
  // The strands are not opposite each other: that gives the major and minor groove.
  const GROOVE = 2.5;
  const strokes: Stroke[] = [
    { points: arc(200, (t) => at(t, 0)), color: [0.01, 0.95, 0.32] },
    { points: arc(200, (t) => at(t, GROOVE)), color: [1, 0.03, 0.55] },
  ];
  for (let k = 0; k < RUNGS; k++) {
    const t = (k + 0.5) / RUNGS, a = at(t, 0), b = at(t, GROOVE), [near, far] = pairs[k % 3];
    strokes.push({ points: [a, b], color: (u) => (u < 0.5 ? near : far) });
  }
  const turn = (p: Vec): Vec => tilt(p, 0.12, -0.62);
  return trace(strokes, n, [{ axis: turn([0, 1, 0]), rate: 0.42 }], turn);
}

/** An invented fastback coupe: x forward, y up, z to the side; metres of the real car. */
export function coupe(n: number): Formation {
  const body: Rgb = [0.04, 0.42, 1], glass: Rgb = [0.35, 0.8, 1], rim: Rgb = [0.75, 0.8, 0.9], white: Rgb = [1, 0.95, 0.85], red: Rgb = [1, 0.015, 0.01];
  const smooth = (p: Vec[]): Vec[] => arc(48, (t) => spline(p, t));
  const wheel = (x: number, r: number, from: number, to: number): Vec[] => arc(32, (t) => {
    const a = from + (to - from) * t;
    return [x + r * Math.cos(a), 0.34 + r * Math.sin(a), 0.93];
  });
  const across = (x: number, y: number, z: number, bulge = 0): Vec[] => arc(16, (t) => {
    const u = t * 2 - 1;
    return [x + bulge * (1 - u * u), y + 0.03 * (1 - u * u), z * u];
  });
  const strokes: Stroke[] = [
    ...both([
      { points: [[2.1, 0.6, 0.45], [2.0, 0.64, 0.8]], color: white },
      { points: [[2.13, 0.5, 0.45], [2.03, 0.54, 0.8]], color: white },
    ]),
    { points: across(-2.2, 0.76, 0.84, -0.06), color: red },
    { points: across(-2.2, 0.64, 0.84, -0.06), color: red },
    // Centre line: nose, bonnet, windscreen, roof, fastback, ducktail.
    { points: smooth([[2.22, 0.5, 0], [1.9, 0.68, 0], [1.05, 0.85, 0], [0.3, 1.2, 0], [-0.35, 1.26, 0], [-1.3, 1.08, 0], [-2.0, 0.9, 0], [-2.26, 0.94, 0]]), color: body },
    ...both([
      { points: smooth([[2.05, 0.56, 0.84], [1.38, 0.8, 0.93], [0.4, 0.72, 0.9], [-0.5, 0.75, 0.92], [-1.35, 0.9, 0.97], [-2.2, 0.84, 0.86]]), color: body },
      { points: smooth([[1.02, 0.82, 0.76], [0.32, 1.14, 0.6], [-0.35, 1.19, 0.58], [-1.2, 1.02, 0.64], [-1.75, 0.9, 0.72]]), color: glass },
      { points: wheel(1.36, 0.33, 0, TAU).slice(0, -1), closed: true, color: rim },
      { points: wheel(-1.34, 0.33, 0, TAU).slice(0, -1), closed: true, color: rim },
      { points: [[0.9, 0.2, 0.93], [-0.88, 0.2, 0.95]], color: body },
      { points: [[2.08, 0.28, 0.8], [1.8, 0.24, 0.92]], color: body },
      { points: [[-1.78, 0.26, 0.95], [-2.2, 0.34, 0.84]], color: body },
      { points: [[1.9, 0.68, 0.42], [1.1, 0.87, 0.5]], color: body },
      { points: [[-0.42, 1.14, 0.62], [-0.5, 0.78, 0.9]], color: glass },
    ]),
    { points: across(2.1, 0.28, 0.8, 0.14), color: body },
    { points: across(2.1, 0.44, 0.84, 0.1), color: body },
    { points: across(1.02, 0.83, 0.74, 0.1), color: glass },
    { points: across(0.3, 1.16, 0.56, 0.05), color: glass },
    { points: across(-0.38, 1.2, 0.54), color: glass },
    { points: across(-1.72, 0.92, 0.68), color: glass },
    { points: across(-2.24, 0.92, 0.84, -0.04), color: body },
    { points: across(-2.2, 0.34, 0.82, -0.05), color: body },
  ];
  // Three-quarter view of the front.
  const turn = ([x, y, z]: Vec): Vec => {
    const c = Math.cos(0.5), s = Math.sin(0.5);
    return tilt([-x * c + z * s, y - 0.65, x * s + z * c], 0.16, 0);
  };
  return trace(strokes, n, [{ axis: [0, 1, 0], rate: 0.16 }], turn);
}

/** Catmull-Rom through all points; t from 0 to 1. */
function spline(p: Vec[], t: number): Vec {
  const k = Math.min(Math.floor(t * (p.length - 1)), p.length - 2), u = t * (p.length - 1) - k;
  const [a, b, c, d] = [p[Math.max(k - 1, 0)], p[k], p[k + 1], p[Math.min(k + 2, p.length - 1)]];
  return [0, 1, 2].map((i) => 0.5 * (2 * b[i] + (c[i] - a[i]) * u + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * u * u + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * u * u * u)) as Vec;
}

/** Rough coastlines as longitude and latitude pairs, drawn by hand. */
const LAND: [number, number][][] = [
  [[-166, 66], [-125, 71], [-82, 73], [-58, 50], [-80, 27], [-97, 18], [-82, 8], [-106, 22], [-123, 38], [-132, 56]],
  [[-56, 82], [-20, 81], [-40, 60], [-55, 68]],
  [[-78, 9], [-50, 1], [-35, -7], [-48, -27], [-68, -55], [-74, -36], [-81, -5]],
  [[-17, 28], [10, 37], [33, 31], [51, 11], [40, -16], [20, -35], [10, 1], [-16, 8]],
  [[-10, 37], [-2, 50], [8, 60], [28, 71], [100, 77], [178, 68], [140, 52], [122, 31], [108, 11], [100, 8], [92, 22], [78, 8], [68, 24], [58, 22], [45, 12], [36, 34], [20, 38]],
  [[113, -22], [131, -11], [143, -11], [153, -28], [141, -39], [115, -35]],
];

export function onLand(lon: number, lat: number): boolean {
  if (lat < -72) return true;
  return LAND.some((shape) => {
    let inside = false;
    for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
      const [x1, y1] = shape[i], [x2, y2] = shape[j];
      if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) inside = !inside;
    }
    return inside;
  });
}

export function globe(n: number): Formation {
  const color = (_: number, [x, y, z]: Vec): Rgb => {
    const lat = (Math.asin(Math.min(1, Math.max(-1, y))) * 180) / Math.PI, lon = (Math.atan2(-z, x) * 180) / Math.PI;
    if (Math.abs(lat) > 74) return [0.8, 0.92, 1];
    return onLand(lon, lat) ? [0.12, 1, 0.16] : [0.01, 0.2, 1];
  };
  const strokes: Stroke[] = [];
  for (const lat of [0, 18, -18, 36, -36, 54, -54, 72, -72]) {
    const r = Math.cos((lat * Math.PI) / 180), y = Math.sin((lat * Math.PI) / 180);
    strokes.push({ points: arc(96, (t) => [r * Math.cos(t * TAU), y, r * Math.sin(t * TAU)]).slice(0, -1), closed: true, color });
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * TAU;
    strokes.push({ points: arc(48, (t) => {
      const lat = (t - 0.5) * Math.PI;
      return [Math.cos(lat) * Math.cos(a), Math.sin(lat), Math.cos(lat) * Math.sin(a)];
    }), color });
  }
  // Satellites: a body with two panels, two on each of three orbits at different heights.
  const orbits = [{ r: 1.36, axis: tilt([0, 1, 0], 0.5, 0.6), rate: 0.42 }, { r: 1.56, axis: tilt([0, 1, 0], -0.4, -0.9), rate: 0.34 }, { r: 1.76, axis: tilt([0, 1, 0], 0.35, -0.25), rate: -0.26 }];
  const satellites = orbits.flatMap(({ r, axis }, k): Stroke[] => {
    const u = norm(cross(axis, [0, 0, 1])), v = cross(axis, u);
    return [0, Math.PI].flatMap((start) => {
      const at = (angle: number, aside: number): Vec => [0, 1, 2].map((i) => r * (u[i] * Math.cos(angle) + v[i] * Math.sin(angle)) + axis[i] * aside) as Vec;
      return [
        { points: [at(start, -0.2), at(start, 0.2)], color: [1, 0.75, 0.2] as Rgb, group: k + 1 },
        { points: [at(start - 0.14, 0), at(start + 0.14, 0)], color: [1, 0.95, 0.9] as Rgb, group: k + 1, effect: FLASH },
      ];
    });
  });
  const axis = tilt([0, 1, 0], 0.2, -0.41);
  // Only the globe is turned; the orbits are already in the final frame.
  const turned = strokes.map((s): Stroke => ({ ...s, points: s.points.map((p) => tilt(p, 0.2, -0.41)), color: (t, p) => color(t, untilt(p, 0.2, -0.41)) }));
  return trace([...satellites, ...turned], n, [{ axis, rate: 0.3 }, ...orbits.map(({ axis: a, rate }) => ({ axis: a, rate }))]);
}

function untilt([x, y, z]: Vec, aroundX: number, aroundZ: number): Vec {
  const [cx, sx, cz, sz] = [Math.cos(aroundX), Math.sin(aroundX), Math.cos(aroundZ), Math.sin(aroundZ)];
  const v = y * cx + z * sx;
  return [x * cz + v * sz, -x * sz + v * cz, -y * sx + z * cx];
}
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec): Vec => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

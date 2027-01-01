import { describe, expect, it } from 'vitest';
import { FORMATIONS, design } from '../formations/index.ts';
import { formation, type Formation } from '../formations/formation.ts';
import { assignment, finish } from '../swarm/assign.ts';
import { CONTACT } from '../swarm/avoid.ts';
import { G, attitude, up, type Vec } from '../swarm/dynamics.ts';
import { DOWN, FLYING, MAX_SPEED, MAX_THRUST, MAX_TILT, STEP, Swarm } from '../swarm/swarm.ts';
import { random } from './random.ts';

const still = (points: Vec[], height = 40): Formation => {
  const f = formation(points.map((p) => ({ p, color: [1, 1, 1], effect: 0, group: 0 })), []);
  f.height = height;
  return f;
};
const run = (s: Swarm, seconds: number, each?: () => void): void => {
  for (let i = 0; i < Math.round(seconds / STEP); i++) { s.step(); each?.(); }
};
const fly = (s: Swarm, f: Formation): void => { s.morph(() => f); s.think(); };
const axis = (s: Swarm, i: number): Vec => up([0, 0, 0], s.quat, i * 4);

describe('flight', () => {
  it('reaches a waypoint within 0.15 m without exceeding thrust, tilt or speed', () => {
    const s = new Swarm(1);
    fly(s, still([[30, 0, -18]]));
    let thrust = 0, tilt = 0, speed = 0, over = 0;
    run(s, s.morphLength + 3, () => {
      thrust = Math.max(thrust, s.thrust[0]);
      tilt = Math.max(tilt, Math.acos(axis(s, 0)[1]));
      speed = Math.max(speed, Math.hypot(s.vel[0], s.vel[1], s.vel[2]));
      over = Math.max(over, s.pos[0] - 30);
    });
    expect(s.miss(0)).toBeLessThan(0.15);
    expect(Math.hypot(s.vel[0], s.vel[1], s.vel[2])).toBeLessThan(0.1);
    expect(thrust).toBeLessThanOrEqual(MAX_THRUST);
    expect(speed).toBeLessThanOrEqual(MAX_SPEED + 1e-3);
    expect(tilt).toBeGreaterThan(0.25);
    expect(tilt).toBeLessThan(MAX_TILT + 0.1);
    expect(over).toBeLessThan(0.5);
  });

  it('points the rotors along acceleration minus gravity', () => {
    const q = [0, 0, 0, 1];
    for (const a of [[0, 0, 0], [6, 0, 0], [-4, 3, 7], [0, -5, -9]] as Vec[]) for (const yaw of [0, 1.1, -2.6]) {
      const f: Vec = [a[0], a[1] + G, a[2]], l = Math.hypot(...f);
      attitude(q, 0, f[0] / l, f[1] / l, f[2] / l, yaw);
      const u = up([0, 0, 0], q, 0);
      for (let c = 0; c < 3; c++) expect(u[c]).toBeCloseTo(f[c] / l, 5);
    }
  });

  it('leans into steady wind and still holds its place', () => {
    const s = new Swarm(1);
    fly(s, still([[0, 0, 0]]));
    s.wind[0] = 12;
    run(s, s.morphLength + 8);
    expect(s.miss(0)).toBeLessThan(0.3);
    expect(axis(s, 0)[0]).toBeLessThan(-0.2);
  });
});

describe('avoidance', () => {
  it.each([[0, 0, 0], [0.3, 0, 0], [0, 0.2, 0.1]])('keeps two drones apart when they swap places head-on, offset %s %s %s', (x, y, z) => {
    const s = new Swarm(2);
    fly(s, still([[-9, 0, 0], [9 + x, y, z]]));
    run(s, s.morphLength + 2);
    // Force the swap that the assignment would never choose.
    const f = s.formation!;
    fly(s, f);
    s.slot.reverse();
    (s as unknown as { morphLength: number }).morphLength = 3.5;
    let closest = Infinity;
    run(s, 7, () => { closest = Math.min(closest, Math.hypot(s.pos[0] - s.pos[3], s.pos[1] - s.pos[4], s.pos[2] - s.pos[5])); });
    expect(closest).toBeGreaterThan(CONTACT);
    expect(closest).toBeLessThan(4);
    expect(s.collisions).toBe(0);
    expect(Math.max(s.miss(0), s.miss(1))).toBeLessThan(0.15);
  });
});

describe('assignment', () => {
  const cloud = (n: number, seed: number): Float32Array => {
    const r = random(seed);
    return Float32Array.from({ length: n * 3 }, () => r() * 60);
  };
  const length = (a: Float32Array, b: Float32Array, t: ArrayLike<number>, power = 1): number => {
    let sum = 0;
    for (let i = 0; i < t.length; i++) sum += Math.hypot(a[i * 3] - b[t[i] * 3], a[i * 3 + 1] - b[t[i] * 3 + 1], a[i * 3 + 2] - b[t[i] * 3 + 2]) ** power;
    return sum;
  };

  it('finds the best of all permutations', () => {
    for (let seed = 1; seed < 30; seed++) {
      const a = cloud(6, seed), b = cloud(6, seed + 100);
      let best = Infinity;
      const permute = (rest: number[], done: number[]): void => {
        if (!rest.length) best = Math.min(best, length(a, b, done, 2));
        rest.forEach((x, i) => permute(rest.filter((_, k) => k !== i), [...done, x]));
      };
      permute([0, 1, 2, 3, 4, 5], []);
      expect(length(a, b, finish(assignment(a, b)), 2)).toBeCloseTo(best, 3);
    }
  });

  it('gives every drone its own target and less than half the path of a random order', () => {
    const a = cloud(512, 7), b = cloud(512, 8), t = finish(assignment(a, b));
    expect(new Set(t).size).toBe(512);
    expect(length(a, b, t)).toBeLessThan(0.5 * length(a, b, Array.from({ length: 512 }, (_, i) => i)));
  });
});

describe('the show with 512 drones', () => {
  it('flies every formation in turn without a collision', { timeout: 120_000 }, () => {
    const s = new Swarm(512, random(3));
    for (const { id } of [...FORMATIONS, FORMATIONS[0]]) {
      s.morph(design(id, '2027'));
      s.think();
      let closest = Infinity;
      run(s, 8, () => { if (s.separation < closest) closest = s.separation; });
      expect(s.convergence()).toBe(1);
      expect(closest).toBeGreaterThan(CONTACT);
    }
    expect(s.collisions).toBe(0);
  });

  it('redraws the whole figure after 10 % fail, and again after a relaunch', { timeout: 60_000 }, () => {
    const s = new Swarm(512, random(5));
    s.morph(design('globe', ''));
    s.think();
    run(s, 9);
    expect(s.fail(0.1)).toBe(51);
    s.think();
    expect(s.alive).toBe(461);
    expect(s.formation!.n).toBe(461);
    // Later, passing satellites make a few drones give way for a moment.
    run(s, 8);
    const slots = new Set<number>();
    for (let i = 0; i < 512; i++) {
      if (s.state[i] === FLYING) slots.add(s.slot[i]);
      else { expect(s.state[i]).toBe(DOWN); expect(s.pos[i * 3 + 1]).toBeLessThan(2); }
    }
    expect(slots.size).toBe(461);
    expect(s.convergence()).toBe(1);
    expect(s.relaunch()).toBe(51);
    s.think();
    run(s, 9);
    expect(s.alive).toBe(512);
    expect(s.convergence()).toBe(1);
  });

  it.each([[128, 1], [128, 2], [256, 10]])('%i drones keep apart after a tenth of them fail, seed %i', { timeout: 60_000 }, (n, seed) => {
    const s = new Swarm(n, random(seed));
    for (const { id } of FORMATIONS) {
      s.morph(design(id, '2027'));
      s.think();
      run(s, 7);
      s.fail(0.1);
      s.think();
      run(s, 7);
      s.relaunch();
      s.think();
      run(s, 7);
    }
    expect(s.collisions).toBe(0);
  });

  it('rewrites a flat text without squeezing drones together', { timeout: 60_000 }, () => {
    for (let wait = 5.5; wait < 7.5; wait += 0.25) {
      const s = new Swarm(128, random(1));
      for (const [id, text, seconds] of [['globe', '', wait], ['text', '2027', 6], ['text', 'HAPPY NEW YEAR', 6]] as const) {
        s.morph(design(id, text));
        s.think();
        run(s, seconds);
      }
      expect(s.collisions).toBe(0);
    }
  });

  it('keeps apart when figures change before they are finished', { timeout: 60_000 }, () => {
    const s = new Swarm(256, random(4)), r = random(6);
    for (let k = 0; k < 16; k++) {
      s.morph(design(FORMATIONS[Math.floor(r() * 6)].id, '2027'));
      // Slow machines need a while to plan.
      run(s, r() * 0.3);
      s.think();
      run(s, 0.4 + r() * 3);
    }
    run(s, 8);
    expect(s.convergence()).toBe(1);
    expect(s.collisions).toBe(0);
  });

  it('holds formation through a gust', { timeout: 60_000 }, () => {
    const s = new Swarm(256, random(9));
    s.morph(design('coupe', ''));
    s.think();
    run(s, 9);
    s.gust();
    let lean = 0, worst = 0;
    run(s, 5, () => { lean = Math.min(lean, axis(s, 0)[0]); worst = Math.max(worst, s.miss(0)); });
    expect(lean).toBeLessThan(-0.25);
    expect(worst).toBeGreaterThan(0.2);
    expect(worst).toBeLessThan(4);
    run(s, 4);
    expect(s.convergence()).toBe(1);
    expect(s.collisions).toBe(0);
  });
});

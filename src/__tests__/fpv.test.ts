import { describe, expect, it } from 'vitest';
import { GATES, GATE_IN, GATE_OUT, crossing, type Gate } from '../fpv/course.ts';
import { Pilot, type Sticks } from '../fpv/pilot.ts';
import { Race } from '../fpv/race.ts';
import { design } from '../formations/index.ts';
import { STEP, Swarm } from '../swarm/swarm.ts';
import { autopilot } from './autopilot.ts';
import { random } from './random.ts';

const HOLD: Sticks = { pitch: 0, roll: 0, yaw: 0, climb: 0, boost: false };

describe('gates', () => {
  const gate: Gate = { p: [0, 10, 0], dir: [0, 0, -1] };
  it('sees a pass only through the opening and only forwards', () => {
    expect(crossing(gate, [1, 10, 3], [1, 10, -1])).toEqual({ through: true, at: 0.75 });
    expect(crossing(gate, [1, 10, -1], [1, 10, 3])).toBeNull();
    expect(crossing(gate, [0, 10, 5], [0, 10, 2])).toBeNull();
    expect(crossing(gate, [0, 10 + (GATE_IN + GATE_OUT) / 2, 1], [0, 10 + (GATE_IN + GATE_OUT) / 2, -1])?.through).toBe(false);
    expect(crossing(gate, [GATE_OUT + 0.1, 10, 1], [GATE_OUT + 0.1, 10, -1])).toBeNull();
  });
  it('catches a fast drone that jumps the plane in one step', () => {
    expect(crossing(gate, [0, 10, 40], [0, 10, -40])?.through).toBe(true);
  });
  it('counts a step that starts exactly on the plane once', () => {
    expect(crossing(gate, [0, 10, 1], [0, 10, 0])).toBeNull();
    expect(crossing(gate, [0, 10, 0], [0, 10, -1])?.at).toBeCloseTo(0);
  });
});

describe('race', () => {
  const pass = (race: Race, gate: number, dt: number) => {
    const { p, dir } = GATES[gate];
    return race.step(p.map((x, c) => x - dir[c]), p.map((x, c) => x + dir[c]), dt);
  };
  it('times a lap, keeps the order and compares splits with the best lap', () => {
    const race = new Race();
    expect(pass(race, 3, 1)).toBeNull();
    expect(pass(race, 0, 2)).toMatchObject({ kind: 'start' });
    expect(race.time).toBeCloseTo(1);
    for (let g = 1; g < GATES.length; g++) expect(pass(race, g, 2)).toMatchObject({ kind: 'gate', gate: g, delta: null });
    expect(pass(race, 0, 2)).toMatchObject({ kind: 'lap', best: true });
    expect(race.best!.time).toBeCloseTo(24);
    expect(race.best!.splits).toHaveLength(11);
    expect(pass(race, 1, 3)!.delta).toBeCloseTo(0.5);
    for (let g = 2; g < GATES.length; g++) pass(race, g, 3);
    expect(pass(race, 0, 3)).toMatchObject({ kind: 'lap', best: false });
    expect(race.best!.time).toBeCloseTo(24);
    expect(race.laps).toBe(2);
  });
});

describe('race drone', () => {
  const fly = (pilot: Pilot, sticks: Partial<Sticks>, seconds: number): void => {
    for (let t = 0; t < seconds; t += STEP) pilot.step({ ...HOLD, ...sticks }, STEP);
  };
  it('hovers without input and brakes to a stop', () => {
    const pilot = new Pilot(), y = pilot.p[1];
    fly(pilot, { pitch: 1 }, 2);
    expect(pilot.speed).toBeGreaterThan(12);
    fly(pilot, {}, 6);
    expect(pilot.speed).toBeLessThan(0.3);
    expect(Math.abs(pilot.p[1] - y)).toBeLessThan(1.5);
  });
  it('goes where the sticks point', () => {
    const pilot = new Pilot();
    fly(pilot, { roll: 1 }, 1);
    expect(pilot.v[0]).toBeGreaterThan(4);
    pilot.reset();
    fly(pilot, { climb: 1 }, 1);
    expect(pilot.v[1]).toBeGreaterThan(9);
    pilot.reset();
    fly(pilot, { yaw: 1 }, 0.5);
    fly(pilot, { pitch: 1 }, 1);
    expect(pilot.v[0]).toBeGreaterThan(4);
  });
  it('is faster with boost', () => {
    const slow = new Pilot(), fast = new Pilot();
    fly(slow, { pitch: 1 }, 5);
    fly(fast, { pitch: 1, boost: true }, 5);
    expect(fast.speed).toBeGreaterThan(slow.speed * 1.2);
  });
  it('can fly two whole laps through the live show, and the swarm makes room', { timeout: 60_000 }, () => {
    const swarm = new Swarm(512, random(4)), pilot = new Pilot(), race = new Race();
    swarm.morph(design('globe', ''));
    swarm.think();
    for (let t = 0; t < 8; t += STEP) swarm.step();
    swarm.pilot = pilot;
    const clips: number[] = [];
    let t = 0;
    for (; t < 150 && race.laps < 2; t += STEP) {
      const before = [...pilot.p];
      pilot.step(autopilot(pilot, race.next), STEP);
      const e = race.step(before, pilot.p, STEP);
      if (e?.kind === 'clip') { pilot.clip(); clips.push(e.gate); }
      swarm.step();
    }
    console.log('lap', race.best?.time, 'next', race.next, 'hits', swarm.pilotHits, 'clips', clips, 'swarm hits', swarm.collisions, 'sep', swarm.separation);
    expect(race.laps).toBe(2);
    expect(race.best!.time).toBeLessThan(50);
    expect(swarm.pilotHits).toBeLessThan(3);
  });
});

import { describe, expect, it } from 'vitest';
import { FORMATIONS, design } from '../formations/index.ts';
import { SPACING } from '../formations/formation.ts';
import { readable } from '../formations/font.ts';
import { banner, wrap } from '../formations/text.ts';
import { place } from '../swarm/swarm.ts';
import type { Vec } from '../swarm/dynamics.ts';

describe('formations', () => {
  for (const { id } of FORMATIONS) it.each([512, 461, 256, 128, 37])(`${id} places exactly %i drones at a safe distance while it turns`, (n) => {
    const f = design(id, '2027')(n);
    expect(f.n).toBe(n);
    for (const seconds of [0, 7, 31]) {
      const angles = f.spins.map((s) => s.rate * seconds);
      const p = Array.from({ length: n }, (_, i): Vec => { const o: Vec = [0, 0, 0]; place(f, i, angles, o); return o; });
      let closest = Infinity, low = Infinity;
      p.forEach((a, i) => {
        low = Math.min(low, a[1]);
        for (let j = 0; j < i; j++) closest = Math.min(closest, Math.hypot(a[0] - p[j][0], a[1] - p[j][1], a[2] - p[j][2]));
      });
      expect(closest).toBeGreaterThan(SPACING * 0.93);
      expect(low).toBeGreaterThan(8);
    }
    for (let i = 0; i < n; i++) expect(Math.max(...f.color.subarray(i * 3, i * 3 + 3))).toBeGreaterThan(0.3);
  });
});

describe('text', () => {
  /** What a viewer in front of the banner sees, as rows of cells. */
  const picture = (text: string, n: number, k: number): string[] => {
    const f = banner(text, n);
    const seen = new Set<string>();
    const xs = new Set<number>();
    for (let i = 0; i < n; i++) xs.add(Math.round(f.pos[i * 3] * 100));
    const sorted = [...xs].sort((a, b) => a - b), pitch = Math.min(...sorted.slice(1).map((x, i) => x - sorted[i]).filter((d) => d > 50)) / 100;
    const left = Math.min(...f.pos.filter((_, i) => i % 3 === 0)), top = Math.max(...Array.from({ length: n }, (_, i) => f.pos[i * 3 + 1]));
    for (let i = 0; i < n; i++) seen.add(`${Math.floor(Math.round((f.pos[i * 3] - left) / pitch) / k)},${Math.floor(Math.round((top - f.pos[i * 3 + 1]) / pitch) / k)}`);
    return Array.from({ length: 7 }, (_, y) => Array.from({ length: 23 }, (_, x) => (seen.has(`${x},${y}`) ? '#' : '.')).join(''));
  };

  it('writes 2027 readably', () => {
    // 57 lit cells: one drone each, nothing spare.
    expect(picture('2027', 57, 1)).toEqual([
      '.###...###...###..#####',
      '#...#.#...#.#...#.....#',
      '....#.#...#.....#....#.',
      '..##..#...#...##....#..',
      '.#....#...#..#.....#...',
      '#.....#...#.#......#...',
      '#####..###..#####..#...',
    ]);
  });

  it('accepts any input', () => {
    expect(readable('  héllo   wörld ')).toBe('HELLO WORLD');
    expect(readable('東京')).toBe('??');
    for (const t of ['', '   ', '!', 'W', 'THE QUICK BROWN FOX JUMPS', 'éè', '🚀']) expect(banner(t, 512).n).toBe(512);
  });

  it('breaks long phrases into even lines', () => {
    expect(wrap('2027')).toEqual(['2027']);
    expect(wrap('HAPPY NEW YEAR')).toEqual(['HAPPY', 'NEW YEAR']);
  });
});

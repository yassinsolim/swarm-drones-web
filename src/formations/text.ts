import type { Vec } from '../swarm/dynamics.ts';
import { SPACING, STEADY, formation, type Formation, type Rgb } from './formation.ts';
import { line, readable, type Cell } from './font.ts';

export const MAX_TEXT = 24;
const WIDEST = 62;

/** Breaks long phrases at spaces into lines of similar length. */
export function wrap(text: string): string[] {
  const words = text.split(' ');
  const rows = Math.min(words.length, text.length > 16 ? 3 : text.length > 8 ? 2 : 1);
  let best = [text], width = Infinity;
  const split = (from: number, left: number, done: string[]): void => {
    if (left === 1) {
      const lines = [...done, words.slice(from).join(' ')], w = Math.max(...lines.map((l) => line(l).width));
      if (w < width) { width = w; best = lines; }
      return;
    }
    for (let to = from + 1; to <= words.length - left + 1; to++) split(to, left - 1, [...done, words.slice(from, to).join(' ')]);
  };
  split(0, rows, []);
  return best;
}

/** Floating letters: every cell becomes a block of k × k drones, several layers deep. Spare drones draw rails above and below. */
export function banner(phrase: string, n: number): Formation {
  const text = readable(phrase) || '?';
  const lines = wrap(text).map(line);
  const width = Math.max(...lines.map((l) => l.width)), tall = lines.length * 9 - 2;
  let cells: Cell[] = lines.flatMap((l, row) => l.cells.map((c) => ({ x: c.x + (width - l.width) / 2, y: c.y + (lines.length - 1 - row) * 9 })));
  // Too much text for the fleet: thin it out evenly.
  if (cells.length > n) cells = Array.from({ length: n }, (_, i) => cells[Math.floor((i * cells.length) / n)]);

  let k = 1, layers = 1, score = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 3; b++) {
    const used = cells.length * a * a * b;
    const value = used / n + (b > 1 ? 0.25 : 0);
    if (used <= n && value > score) { score = value; k = a; layers = b; }
  }
  const pitch = Math.min(Math.max(WIDEST / (width * k), SPACING), 2.6);
  const points: { p: Vec; color: Rgb; effect: number; group: number }[] = [];
  const middle = (width * k - 1) / 2, centre = (tall * k - 1) / 2, back = (layers - 1) / 2;
  for (let layer = 0; layer < layers; layer++) {
    for (const c of cells) for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
      const x = c.x * k + i - middle, t = x / (width * k) + 0.5;
      // Cyan to warm white to amber across the word; deeper layers glow deep blue.
      const front: Rgb = t < 0.5 ? [0.06 + 1.6 * t, 0.72 + 0.2 * t, 1 - 0.7 * t] : [0.86 + 0.28 * (t - 0.5), 0.82 - 0.8 * (t - 0.5), 0.65 - 1.2 * (t - 0.5)];
      points.push({ p: [x * pitch, (c.y * k + j - centre) * pitch, (back - layer) * pitch], color: layer ? [0.004, 0.06, 0.34] : front, effect: STEADY, group: 0 });
    }
  }
  const spare = n - points.length;
  if (spare > 0) {
    const room = Math.max(1, Math.floor(width * k)), rails = Math.ceil(spare / room);
    for (let r = 0, left = spare; r < rails; r++) {
      const here = Math.ceil(left / (rails - r));
      left -= here;
      const below = r % 2 === 0, step = Math.floor(r / 2) % layers, out = Math.floor(r / 2 / layers);
      const y = (below ? -1 : 1) * (centre + 2 + out) * pitch;
      for (let i = 0; i < here; i++) {
        points.push({ p: [(here === 1 ? 0 : (i / (here - 1) - 0.5) * (width * k - 1)) * pitch, y, (back - step) * pitch], color: [1, 0.3, 0.02], effect: STEADY, group: 0 });
      }
    }
  }
  return formation(points, []);
}

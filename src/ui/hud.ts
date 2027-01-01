import { FORMATIONS, design, type FormationId } from '../formations/index.ts';
import { GATES } from '../fpv/course.ts';
import type { Pilot } from '../fpv/pilot.ts';
import type { Race, RaceEvent } from '../fpv/race.ts';
import type { Stage } from '../render/stage.ts';
import type { Swarm } from '../swarm/swarm.ts';
import type { Vec } from '../swarm/dynamics.ts';
import { clock, el, put } from './dom.ts';

/** Formation buttons, each with a picture drawn from its own drone positions. */
export function formationButtons(text: string, choose: (id: FormationId) => void): { mark(id: FormationId): void; redraw(text: string): void } {
  const box = el('formations');
  const pictures = new Map<string, HTMLCanvasElement>();
  FORMATIONS.forEach(({ id, name }, i) => {
    const button = document.createElement('button');
    button.dataset.formation = id;
    button.title = `${name} (${i + 1})`;
    const canvas = document.createElement('canvas');
    canvas.width = 156;
    canvas.height = 92;
    button.append(canvas, name);
    button.addEventListener('click', () => choose(id));
    box.append(button);
    pictures.set(id, canvas);
    draw(canvas, id, text);
  });
  return {
    mark(id) { for (const b of box.querySelectorAll<HTMLElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.formation === id)); },
    redraw(t) { draw(pictures.get('text')!, 'text', t); },
  };
}

function draw(canvas: HTMLCanvasElement, id: FormationId, text: string): void {
  const f = design(id, text)(256), g = canvas.getContext('2d')!;
  const k = Math.min(canvas.width / 2 / f.half[0], canvas.height / 2 / f.half[1]) * 0.9;
  g.clearRect(0, 0, canvas.width, canvas.height);
  // Back layers come last in the list, so draw them first.
  for (let i = f.n - 1; i >= 0; i--) {
    const [r, gr, b] = f.color.subarray(i * 3, i * 3 + 3);
    const c = (v: number): number => Math.round(255 * Math.min(1, v) ** 0.45);
    g.fillStyle = `rgb(${c(r)} ${c(gr)} ${c(b)})`;
    g.beginPath();
    g.arc(canvas.width / 2 + f.pos[i * 3] * k, canvas.height / 2 - f.pos[i * 3 + 1] * k, 1.5, 0, 7);
    g.fill();
  }
}

export function showTelemetry(swarm: Swarm, fps: number): void {
  const wind: Vec = [0, 0, 0];
  swarm.windAt(0, swarm.formation?.height ?? 20, 0, wind);
  put('t-active', `${swarm.alive} / ${swarm.n}`);
  put('t-converged', `${Math.floor(swarm.convergence() * 100)}%`);
  put('t-separation', Number.isFinite(swarm.separation) ? `${swarm.separation.toFixed(2)} m` : '–');
  put('t-thrust', `${Math.round(swarm.meanThrust() * 100)}%`);
  put('t-collisions', String(swarm.collisions));
  put('t-wind', `${Math.hypot(...wind).toFixed(1)} m/s`);
  put('t-fps', fps ? String(Math.round(fps)) : '–');
  el<HTMLButtonElement>('relaunch').disabled = swarm.alive === swarm.n;
  el<HTMLButtonElement>('fail').disabled = swarm.alive < 32;
}

export function showRace(race: Race, pilot: Pilot, stage: Stage): void {
  put('lap', clock(race.time ?? 0));
  put('gate-count', race.time === null ? 'Fly through gate 1' : `Gate ${race.next === 0 ? 'finish' : race.next + 1} of ${GATES.length}`);
  put('best', race.best ? `Best ${clock(race.best.time)}` : 'No best lap');
  put('kmh', String(Math.round(pilot.speed * 3.6)));
  put('metres', String(Math.round(pilot.p[1])));
  const [x, , z, w] = pilot.q, cos = Math.cos(pilot.yaw), sin = Math.sin(pilot.yaw);
  // Lean of the body axis towards the right and the front of the drone.
  const ux = 2 * (pilot.q[0] * pilot.q[1] - w * z), uz = 2 * (pilot.q[1] * z + w * x);
  const right = ux * cos - uz * sin, front = -ux * sin - uz * cos;
  el('horizon-line').setAttribute('transform', `rotate(${((-Math.asin(Math.max(-1, Math.min(1, right))) * 180) / Math.PI * 0.62).toFixed(1)}) translate(0 ${(-front * 16 + Math.sin(pilot.look) * 40).toFixed(1)})`);

  // The arrow sits on the next gate, or at the edge of the screen on the side to turn to.
  const gate = GATES[race.next], marker = el('marker'), s = stage.project(gate.p);
  const far = Math.hypot(gate.p[0] - pilot.p[0], gate.p[1] - pilot.p[1], gate.p[2] - pilot.p[2]);
  const inside = s.front && Math.abs(s.x) < 0.86 && Math.abs(s.y) < 0.8;
  let { x: mx, y: my } = s;
  if (!inside) { const k = 1 / Math.max(Math.abs(mx) / 0.86, Math.abs(my) / 0.66, 1e-3); mx *= k; my *= k; }
  marker.style.transform = `translate(${((mx + 1) / 2) * innerWidth}px, ${((1 - my) / 2) * innerHeight}px)`;
  marker.style.opacity = inside && far < 30 ? '0' : '1';
  (marker.firstElementChild as SVGElement).style.transform = inside ? 'rotate(90deg)' : `rotate(${Math.atan2(-my, mx)}rad)`;
  marker.lastElementChild!.textContent = `${Math.round(far)} m`;
}

let clear = 0;
export function showSplit(e: RaceEvent): void {
  const box = el('split');
  box.className = e.delta === null ? '' : e.delta < 0 ? 'faster' : 'slower';
  const delta = e.delta === null ? '' : `${e.delta < 0 ? '−' : '+'}${Math.abs(e.delta).toFixed(2)}`;
  box.textContent = e.kind === 'start' ? 'Go!' : e.kind === 'clip' ? 'Hit the gate' : e.kind === 'lap' ? (e.best ? `New best lap ${delta}` : `Lap ${delta}`) : delta || `Gate ${e.gate + 1}`;
  clearTimeout(clear);
  clear = window.setTimeout(() => { box.textContent = ''; }, 2200);
}

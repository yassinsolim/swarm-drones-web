import type { Sticks } from '../fpv/pilot.ts';
import type { CameraRig } from '../render/camera.ts';
import { el } from './dom.ts';

const typing = (): boolean => document.activeElement instanceof HTMLInputElement && ['text', 'range'].includes(document.activeElement.type);
const dead = (v: number): number => (Math.abs(v) < 0.1 ? 0 : (v - Math.sign(v) * 0.1) / 0.9);

/** Keyboard, mouse, touch and gamepad. `press` gets the code of single key presses; `flying` is asked before each event. */
export class Input {
  private readonly held = new Set<string>();
  private readonly sticks = { left: [0, 0], right: [0, 0] };
  private boost = false;
  private padHeld: boolean[] = [];
  private lookX = 0;
  private lookY = 0;
  private readonly canvas: HTMLCanvasElement;
  private readonly press: (code: string) => void;

  constructor(canvas: HTMLCanvasElement, rig: CameraRig, flying: () => boolean, press: (code: string) => void) {
    this.canvas = canvas;
    this.press = press;
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (typing()) { if (e.code === 'Escape') (document.activeElement as HTMLElement).blur(); return; }
      if (flying() && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.held.add(e.code); press(e.code); }
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.release());

    const fingers = new Map<number, { x: number; y: number }>();
    canvas.addEventListener('pointerdown', (e) => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      // Browsers refuse the lock for a moment after Esc; dragging still works then. Capturing a locked pointer throws.
      if (flying() && e.pointerType === 'mouse') {
        if (document.pointerLockElement !== canvas) void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
      } else canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    canvas.addEventListener('pointermove', (e) => {
      const locked = document.pointerLockElement === canvas, at = fingers.get(e.pointerId);
      if (flying()) {
        if (locked) { this.lookX += e.movementX; this.lookY += e.movementY; }
        else if (at) { this.lookX += e.clientX - at.x; this.lookY += e.clientY - at.y; at.x = e.clientX; at.y = e.clientY; }
        return;
      }
      if (!at) return;
      const spread = (): number => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
      const before = fingers.size === 2 ? spread() : 0, dx = e.clientX - at.x, dy = e.clientY - at.y;
      at.x = e.clientX;
      at.y = e.clientY;
      if (fingers.size === 2) rig.scale(before / Math.max(spread(), 1));
      else rig.drag(dx, dy);
    });
    const lift = (e: PointerEvent): void => { fingers.delete(e.pointerId); };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (!flying()) rig.scale(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0012)); }, { passive: false });

    for (const side of ['left', 'right'] as const) this.stick(side);
    const boost = el('touch-boost');
    boost.addEventListener('pointerdown', () => { this.boost = true; });
    for (const kind of ['pointerup', 'pointercancel', 'pointerleave'] as const) boost.addEventListener(kind, () => { this.boost = false; });
    el('touch-reset').addEventListener('click', () => press('KeyR'));
  }

  release(): void {
    this.held.clear();
    this.boost = false;
    this.lookX = this.lookY = 0;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  private stick(side: 'left' | 'right'): void {
    const base = document.querySelector<HTMLElement>(`[data-stick=${side}]`)!, knob = base.firstElementChild as HTMLElement;
    const set = (x: number, y: number): void => {
      const l = Math.max(1, Math.hypot(x, y));
      this.sticks[side] = [x / l, y / l];
      knob.style.transform = `translate(${(x / l) * 40}px, ${(y / l) * 40}px)`;
    };
    const move = (e: PointerEvent): void => {
      if (!base.hasPointerCapture(e.pointerId)) return;
      const r = base.getBoundingClientRect();
      set((e.clientX - r.left - r.width / 2) / 46, (e.clientY - r.top - r.height / 2) / 46);
    };
    base.addEventListener('pointerdown', (e) => { base.setPointerCapture(e.pointerId); move(e); });
    base.addEventListener('pointermove', move);
    for (const kind of ['pointerup', 'pointercancel'] as const) base.addEventListener(kind, () => set(0, 0));
  }

  /** Mouse movement since the last call, in radians. */
  look(): [number, number] {
    const out: [number, number] = [this.lookX * 0.0024, this.lookY * 0.0022];
    this.lookX = this.lookY = 0;
    return out;
  }

  read(): Sticks {
    const key = (...codes: string[]): number => (codes.some((c) => this.held.has(c)) ? 1 : 0);
    const { left, right } = this.sticks;
    const s: Sticks = {
      pitch: key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') - dead(right[1]),
      roll: key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft') + dead(right[0]),
      yaw: key('KeyE') - key('KeyQ') + dead(left[0]),
      climb: key('Space') - key('KeyC') - dead(left[1]),
      boost: this.boost || key('ShiftLeft', 'ShiftRight') === 1,
    };
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (pad) {
      const [lx, ly, rx, ry] = pad.axes;
      s.yaw += dead(lx); s.climb -= dead(ly); s.roll += dead(rx); s.pitch -= dead(ry);
      s.boost ||= (pad.buttons[7]?.value ?? 0) > 0.3;
      const down = pad.buttons.map((b) => b.pressed);
      const buttons: [number, string][] = [[1, 'KeyR'], [9, 'KeyF'], [8, 'KeyM']];
      for (const [b, code] of buttons) if (down[b] && !this.padHeld[b]) this.press(code);
      this.padHeld = down;
    }
    for (const k of ['pitch', 'roll', 'yaw', 'climb'] as const) s[k] = Math.min(Math.max(s[k], -1), 1);
    return s;
  }
}

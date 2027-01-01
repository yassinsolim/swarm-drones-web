/** Collision avoidance: short-range repulsion, plus a sidestep when the closest approach ahead is too tight. */

/** Airframe diameter with rotors. Centres closer than this touch. */
export const CONTACT = 0.6;
/** Repulsion starts here; below the spacing of every formation, so it does not disturb a finished one. */
export const SAFETY = 1.2;
/** A falling drone cannot give way, so the others keep further off. */
const WRECK_ROOM = 1.6;
/** At full closing speed this is a quarter of a second of warning. */
const LOOK = 10;
const AHEAD = 0.9;
const PUSH = 30;
const SIDESTEP = 34;
/** Deceleration to count on between two drones, m/s². */
const STOPPING = 3;
/** Acceleration for each m/s above the speed from which they can still stop. */
const BRAKE = 8;
const MOST = 20;

export interface Neighbourhood {
  /** Airborne drones. */
  flying: Uint8Array;
  /** Of these, the ones that still steer. */
  steering: Uint8Array;
}

export class Avoidance {
  readonly accel: Float32Array;
  nearest = Infinity;
  collisions = 0;
  private touching = new Set<number>();
  private readonly head: Int32Array;
  private readonly next: Int32Array;
  private readonly mask: number;
  private readonly cell: Int32Array;

  constructor(n: number) {
    const size = 2 ** Math.ceil(Math.log2(Math.max(n * 4, 16)));
    this.mask = size - 1;
    this.head = new Int32Array(size);
    this.next = new Int32Array(n);
    this.cell = new Int32Array(n * 3);
    this.accel = new Float32Array(n * 3);
  }

  private key(x: number, y: number, z: number): number {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & this.mask;
  }

  update(pos: Float32Array, vel: Float32Array, { flying, steering }: Neighbourhood): void {
    const { accel, head, next, cell } = this;
    const n = next.length;
    accel.fill(0);
    head.fill(-1);
    this.nearest = Infinity;
    const touching = new Set<number>();
    // Each drone is compared with the ones already in the grid, so every pair is seen once.
    for (let i = 0; i < n; i++) {
      if (!flying[i]) continue;
      const a = i * 3;
      const cx = Math.floor(pos[a] / LOOK), cy = Math.floor(pos[a + 1] / LOOK), cz = Math.floor(pos[a + 2] / LOOK);
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) {
        for (let j = head[this.key(x, y, z)]; j >= 0; j = next[j]) {
          const b = j * 3;
          // Different cells can share a bucket.
          if (cell[b] !== x || cell[b + 1] !== y || cell[b + 2] !== z) continue;
          if (!steering[i] && !steering[j]) continue;
          const rx = pos[a] - pos[b], ry = pos[a + 1] - pos[b + 1], rz = pos[a + 2] - pos[b + 2];
          const d2 = rx * rx + ry * ry + rz * rz;
          if (d2 > LOOK * LOOK) continue;
          const d = Math.sqrt(d2);
          if (d < CONTACT) {
            const pair = j * n + i;
            touching.add(pair);
            if (!this.touching.has(pair)) this.collisions++;
          }
          if (steering[i] && steering[j] && d < this.nearest) this.nearest = d;
          push(accel, a, b, steering[i], steering[j], rx, ry, rz, d, vel[a] - vel[b], vel[a + 1] - vel[b + 1], vel[a + 2] - vel[b + 2], steering[i] && steering[j] ? SAFETY : WRECK_ROOM);
        }
      }
      const k = this.key(cx, cy, cz);
      cell[a] = cx; cell[a + 1] = cy; cell[a + 2] = cz;
      next[i] = head[k];
      head[k] = i;
    }
    this.touching = touching;
  }

  /** Makes room for something the swarm does not control, such as the race drone. */
  yieldTo(pos: Float32Array, vel: Float32Array, steering: Uint8Array, p: ArrayLike<number>, v: ArrayLike<number>, room: number): void {
    const reach = room * 3;
    for (let i = 0; i < steering.length; i++) {
      if (!steering[i]) continue;
      const a = i * 3;
      const x = pos[a] - p[0], y = pos[a + 1] - p[1], z = pos[a + 2] - p[2];
      const d = Math.hypot(x, y, z);
      if (d > reach) continue;
      push(this.accel, a, 0, 1, 0, x, y, z, d, vel[a] - v[0], vel[a + 1] - v[1], vel[a + 2] - v[2], room);
    }
  }

  /** Keeps avoidance within what the airframe can answer. */
  clamp(): void {
    const { accel } = this;
    for (let o = 0; o < accel.length; o += 3) {
      const l = Math.hypot(accel[o], accel[o + 1], accel[o + 2]);
      if (l > MOST) { const s = MOST / l; accel[o] *= s; accel[o + 1] *= s; accel[o + 2] *= s; }
    }
  }
}

/** r and v are position and velocity of a relative to b. */
function push(accel: Float32Array, a: number, b: number, moveA: number, moveB: number, rx: number, ry: number, rz: number, d: number, vx: number, vy: number, vz: number, room: number): void {
  let x = 0, y = 0, z = 0;
  if (d < room) {
    const s = (PUSH * (room / Math.max(d, 0.1) - 1)) / Math.max(d, 0.1);
    x = rx * s; y = ry * s; z = rz * s;
    if (d < 1e-4) y = PUSH;
  }
  const closing = -(rx * vx + ry * vy + rz * vz);
  const v2 = vx * vx + vy * vy + vz * vz;
  if (closing > 0 && v2 > 0.25) {
    const t = closing / v2;
    if (t < AHEAD) {
      let mx = rx + vx * t, my = ry + vy * t, mz = rz + vz * t;
      const miss = Math.hypot(mx, my, mz);
      if (miss < room) {
        if (miss < 0.05) {
          // Exactly head-on: both pass on the same hand.
          mx = vz; my = 0.3 * Math.sqrt(v2); mz = -vx;
        }
        // Alone, a drone has to make the whole sidestep itself.
        const s = (SIDESTEP * (moveA && moveB ? 1 : 2.5) * (1 - miss / room) * (1 - t / AHEAD)) / Math.hypot(mx, my, mz);
        x += mx * s; y += my * s; z += mz * s;
      }
    }
  }
  // Never close in faster than both can still brake.
  if (closing > 0 && d > 1e-4) {
    const over = closing / d - Math.sqrt(2 * STOPPING * Math.max(d - CONTACT * 1.15, 0));
    if (over > 0) { const s = (BRAKE * over) / d; x += rx * s; y += ry * s; z += rz * s; }
  }
  if (moveA) { accel[a] += x; accel[a + 1] += y; accel[a + 2] += z; }
  if (moveB) { accel[b] -= x; accel[b + 1] -= y; accel[b + 2] -= z; }
}

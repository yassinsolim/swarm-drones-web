/** Rigid-body flight shared by the swarm and the race drone. Units: metres, seconds, thrust per unit of mass (m/s²). Y is up. */
export const G = 9.81;

/** Attitude loop: natural frequency about 13 rad/s, slightly overdamped. */
const ATTITUDE_P = 180;
const ATTITUDE_D = 25;
const MOTOR_LAG = 0.04;

export type Vec = [number, number, number];
type Numbers = Float32Array | number[];

/** Shortest rotation that takes +Y onto the unit vector b, after turning by `yaw` around +Y. Quaternion order: x, y, z, w. */
export function attitude(out: Numbers, o: number, bx: number, by: number, bz: number, yaw: number): void {
  let x = bz, z = -bx, w = 1 + by;
  const l = Math.hypot(x, z, w);
  if (l < 1e-6) { x = 1; z = 0; w = 0; } else { x /= l; z /= l; w /= l; }
  const s = Math.sin(yaw / 2), c = Math.cos(yaw / 2);
  out[o] = x * c - z * s;
  out[o + 1] = w * s;
  out[o + 2] = z * c + x * s;
  out[o + 3] = w * c;
}

/** The direction the rotors push: body +Y in world space. */
export function up(out: Vec, q: Numbers, o: number): Vec {
  const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3];
  out[0] = 2 * (x * y - w * z);
  out[1] = 1 - 2 * (x * x + z * z);
  out[2] = 2 * (y * z + w * x);
  return out;
}

/** Limits a wanted thrust vector to the tilt and thrust the airframe has. Height wins over sideways push. */
export function limit(f: Vec, tanTilt: number, max: number): Vec {
  f[1] = Math.min(Math.max(f[1], 3), max * 0.96);
  const side = Math.hypot(f[0], f[2]);
  const most = Math.min(f[1] * tanTilt, Math.sqrt(max * max - f[1] * f[1]));
  if (side > most) { f[0] *= most / side; f[2] *= most / side; }
  return f;
}

/** Turns by the angular velocity in world axes. */
export function spin(q: Numbers, o: number, wx: number, wy: number, wz: number, dt: number): void {
  const x = q[o], y = q[o + 1], z = q[o + 2], w = q[o + 3], h = dt / 2;
  const nx = x + h * (wx * w + wy * z - wz * y);
  const ny = y + h * (wy * w + wz * x - wx * z);
  const nz = z + h * (wz * w + wx * y - wy * x);
  const nw = w - h * (wx * x + wy * y + wz * z);
  const l = 1 / Math.hypot(nx, ny, nz, nw);
  q[o] = nx * l; q[o + 1] = ny * l; q[o + 2] = nz * l; q[o + 3] = nw * l;
}

const goal = [0, 0, 0, 1];
const axis: Vec = [0, 1, 0];

/**
 * One step of the attitude loop. Turns the airframe towards the wanted thrust vector `f`
 * and returns the thrust the motors really give, which acts along the current body axis.
 */
export function steer(q: Numbers, qo: number, rate: Numbers, ro: number, f: Vec, yaw: number, thrust: number, max: number, dt: number): number {
  const l = Math.hypot(f[0], f[1], f[2]);
  attitude(goal, 0, f[0] / l, f[1] / l, f[2] / l, yaw);
  const x = -q[qo], y = -q[qo + 1], z = -q[qo + 2], w = q[qo + 3];
  const [gx, gy, gz, gw] = goal;
  const sign = gw * w - gx * x - gy * y - gz * z < 0 ? -2 : 2;
  const ex = sign * (gw * x + gx * w + gy * z - gz * y);
  const ey = sign * (gw * y + gy * w + gz * x - gx * z);
  const ez = sign * (gw * z + gz * w + gx * y - gy * x);
  rate[ro] += (ATTITUDE_P * ex - ATTITUDE_D * rate[ro]) * dt;
  rate[ro + 1] += (ATTITUDE_P * ey - ATTITUDE_D * rate[ro + 1]) * dt;
  rate[ro + 2] += (ATTITUDE_P * ez - ATTITUDE_D * rate[ro + 2]) * dt;
  spin(q, qo, rate[ro], rate[ro + 1], rate[ro + 2], dt);
  up(axis, q, qo);
  const wanted = Math.min(Math.max(f[0] * axis[0] + f[1] * axis[1] + f[2] * axis[2], 1), max);
  return thrust + (wanted - thrust) * Math.min(dt / MOTOR_LAG, 1);
}

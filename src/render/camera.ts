import * as THREE from 'three';
import type { Formation } from '../formations/formation.ts';
import type { Pilot } from '../fpv/pilot.ts';
import type { Swarm } from '../swarm/swarm.ts';
import { FLYING } from '../swarm/swarm.ts';

const SHOW_FOV = 42;
const FPV_FOV = 88;
const REST = 5;

const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** Orbit camera that frames the current figure and sways slowly until the viewer takes over. */
export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(SHOW_FOV, 1, 0.08, 3000);
  /** Follows one drone instead of the figure. */
  follow = false;
  swaying = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  private azimuth = 0;
  private elevation = 0.04;
  private zoom = 1;
  private wantAzimuth = 0;
  private wantElevation = 0.04;
  private wantZoom = 1;
  private distance = 120;
  private height = 20;
  private idle = REST;
  private sway = 0;
  private readonly target = new THREE.Vector3(0, 12, 0);
  private readonly roll = new THREE.Quaternion();
  private chased = -1;
  private readonly goal = new THREE.Vector3();

  drag(dx: number, dy: number): void {
    this.wantAzimuth -= dx * 0.005;
    this.wantElevation = Math.min(Math.max(this.wantElevation + dy * 0.004, -0.3), 1.45);
    this.idle = 0;
  }
  scale(by: number): void {
    this.wantZoom = Math.min(Math.max(this.wantZoom * by, 0.08), 2.2);
    this.idle = 0;
  }
  recentre(): void { this.wantAzimuth = 0; this.wantElevation = 0.04; this.wantZoom = 1; }

  show(dt: number, swarm: Swarm): void {
    const { camera } = this, f: Formation | null = swarm.formation;
    this.fov(SHOW_FOV, 1);
    this.idle += dt;
    if (this.swaying && !this.follow && this.idle > REST) this.sway += dt * Math.min(1, (this.idle - REST) / 3);
    const k = ease(7, dt);
    this.azimuth += (this.wantAzimuth - this.azimuth) * k;
    this.elevation += (this.wantElevation - this.elevation) * k;
    this.zoom += (this.wantZoom - this.zoom) * k;

    const slow = ease(1.1, dt), tan = Math.tan((SHOW_FOV * Math.PI) / 360);
    const [halfX, halfY] = f?.half ?? [26, 14], top = (f?.height ?? 16) + halfY;
    // Fit the figure and some of its reflection; the water line sits below the middle.
    const fit = Math.max((halfX * 1.18) / (tan * camera.aspect), (top * 0.84) / tan, 60) + halfX * 0.25;
    this.distance += (fit - this.distance) * slow;
    this.height += (top * 0.4 - this.height) * slow;
    let distance = this.distance * this.zoom;
    this.goal.set(0, this.height, 0);
    let pull = ease(6, dt);
    if (this.follow) {
      if (this.chased < 0 || swarm.state[this.chased] !== FLYING) this.chased = swarm.state.indexOf(FLYING);
      const i = this.chased;
      if (i >= 0) { this.goal.set(swarm.pos[i * 3], swarm.pos[i * 3 + 1], swarm.pos[i * 3 + 2]); distance = 5 * this.zoom; }
      pull = ease(9, dt);
    } else {
      this.chased = -1;
      // Zoomed in, look at the figure itself rather than at the shore line.
      this.goal.y += Math.max(0, 1 - this.zoom) * ((f?.height ?? 16) - this.height);
    }
    this.target.lerp(this.goal, pull);
    // Writing is read from the front.
    const a = this.azimuth + (f?.spins.length ? 0.36 : 0.16) * Math.sin(this.sway * 0.11), e = this.elevation + (this.follow ? 0.25 : 0);
    camera.position.set(
      this.target.x + distance * Math.sin(a) * Math.cos(e),
      Math.max(1.6, this.target.y + distance * Math.sin(e)),
      this.target.z + distance * Math.cos(a) * Math.cos(e),
    );
    camera.up.set(0, 1, 0);
    camera.lookAt(this.target);
  }

  /** Seen from the race drone. Half of the tilt stays visible, as with a stabilised camera. */
  fly(dt: number, pilot: Pilot, ahead: number): void {
    const { camera } = this, { p, v, q } = pilot;
    this.fov(FPV_FOV + Math.min(pilot.speed * 0.35, 14), ease(4, dt));
    camera.position.set(p[0] + v[0] * ahead, p[1] + v[1] * ahead + 0.06, p[2] + v[2] * ahead);
    const level = new THREE.Quaternion().setFromEuler(new THREE.Euler(pilot.look, pilot.yaw, 0, 'YXZ'));
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pilot.yaw).invert();
    const lean = flat.multiply(this.roll.set(q[0], q[1], q[2], q[3]));
    // Lean in the frame of the drone: z is roll, x is pitch.
    camera.quaternion.copy(level).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(2 * lean.x * 0.12, 0, 2 * lean.z * 0.62)));
  }

  private fov(to: number, k: number): void {
    const fov = this.camera.fov + (to - this.camera.fov) * k;
    if (Math.abs(fov - this.camera.fov) > 0.001) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }
}

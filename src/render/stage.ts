import * as THREE from 'three';
import type { Pilot } from '../fpv/pilot.ts';
import type { Swarm } from '../swarm/swarm.ts';
import { Bay } from './bay.ts';
import { CameraRig } from './camera.ts';
import { DroneView, airframe } from './drones.ts';
import { GateView } from './gates.ts';
import { Post } from './post.ts';

export type View = 'show' | 'fpv';

/** Everything that is drawn. */
export class Stage {
  readonly rig = new CameraRig();
  readonly software: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly bay: Bay;
  private readonly gates = new GateView();
  private readonly cockpit: THREE.Object3D;
  private readonly post: Post;
  private drones: DroneView | null = null;
  private quality: number;
  private slow = 0;
  private smooth = 0;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    this.software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    this.quality = this.software ? 0.5 : 1;
    this.bay = new Bay(this.software ? 0 : 2);
    this.cockpit = this.rotors();
    this.rig.camera.add(this.cockpit);
    this.scene.add(this.bay.group, this.gates.group, this.rig.camera);
    this.gates.group.visible = this.cockpit.visible = false;
    this.post = new Post(this.renderer, this.scene, this.rig.camera, this.software ? 0 : 4);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  /** Front arms of the race drone, at the lower corners of the picture. */
  private rotors(): THREE.Object3D {
    const geometry = airframe();
    geometry.computeBoundingSphere();
    return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      vertexShader: 'attribute float lit; varying float vL; varying vec3 vN; void main(){ vL = lit; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vL; varying vec3 vN; void main(){ gl_FragColor = vec4(mix(vec3(.02,.024,.03)*(1.+vN.y), vec3(1.,.34,.04)*.9, vL),1.); }',
    })).translateY(-0.2).translateZ(-0.06);
  }

  show(swarm: Swarm): void {
    this.drones?.dispose();
    this.drones = new DroneView(swarm);
    this.scene.add(this.drones.group);
  }

  private resize(): void {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
    const ratio = Math.min(devicePixelRatio, 2) * this.quality;
    this.post.resize(w, h, ratio);
    this.bay.resize(w, h, ratio * 0.5);
  }

  /** Lowers the resolution while frames run long, and raises it again after a calm spell. */
  private govern(dt: number): void {
    if (this.software || document.hidden) return;
    if (dt > 1 / 48) { this.slow += dt; this.smooth = 0; } else { this.smooth += dt; this.slow = Math.max(0, this.slow - dt * 0.5); }
    if (this.slow > 1.5 && this.quality > 0.5) { this.quality = Math.max(0.5, this.quality - 0.15); this.slow = this.smooth = 0; this.resize(); }
    else if (this.smooth > 20 && this.quality < 1) { this.quality = Math.min(1, this.quality + 0.15); this.smooth = 0; this.resize(); }
  }

  render(dt: number, moving: number, ahead: number, view: View, swarm: Swarm, pilot: Pilot, gate: number): void {
    this.govern(dt);
    const fpv = view === 'fpv';
    this.gates.group.visible = this.cockpit.visible = fpv;
    if (fpv) { this.rig.fly(dt, pilot, ahead); this.gates.update(swarm.time, gate); } else this.rig.show(dt, swarm);
    this.bay.update(swarm.time, Math.hypot(swarm.wind[0], swarm.wind[2]) + (swarm.gusting ? 12 : 0));
    this.drones?.update(moving, ahead, this.canvas.height, this.rig.camera.fov);
    this.post.render(dt, swarm.time);
  }

  /** The picture as a PNG. Must follow `render` in the same task, before the browser clears the buffer. */
  snapshot(): Promise<Blob | null> { return new Promise((done) => this.canvas.toBlob(done, 'image/png')); }

  /** Where a world point is on the screen: -1 to 1, and whether it is in front. */
  project(p: readonly number[]): { x: number; y: number; front: boolean } {
    const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(this.rig.camera.matrixWorldInverse), front = v.z < 0;
    v.applyMatrix4(this.rig.camera.projectionMatrix);
    return front ? { x: v.x, y: v.y, front } : { x: -v.x, y: -v.y, front };
  }
}

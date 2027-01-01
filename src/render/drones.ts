import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONTACT } from '../swarm/avoid.ts';
import { FLAME, FLASH } from '../formations/formation.ts';
import { DOWN, FALLING, FLYING, PARKED, type Swarm } from '../swarm/swarm.ts';

/** One quadcopter, 0.6 m from rotor tip to rotor tip. The `lit` attribute marks the LED parts. */
export function airframe(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, lit: number, x = 0, y = 0, z = 0): void => {
    g.deleteAttribute('uv');
    g.translate(x, y, z);
    g.setAttribute('lit', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(lit), 1));
    parts.push(g);
  };
  const rotor = CONTACT * 0.17, arm = CONTACT / 2 - rotor;
  add(new THREE.BoxGeometry(0.13, 0.06, 0.18), 0);
  add(new THREE.BoxGeometry(0.1, 0.035, 0.13), 1, 0, -0.045);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2, x = Math.cos(a), z = Math.sin(a);
    const beam = new THREE.BoxGeometry(arm, 0.022, 0.03);
    beam.translate(arm / 2, 0, 0);
    beam.rotateY(-a);
    add(beam, 0);
    add(new THREE.CylinderGeometry(0.02, 0.025, 0.05, 6), 0, x * arm, 0.015, z * arm);
    const ring = new THREE.TorusGeometry(rotor, 0.009, 4, 12);
    ring.rotateX(Math.PI / 2);
    add(ring, 0.35, x * arm, 0.035, z * arm);
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

const ROTATE = /* glsl */ `vec3 turn(vec4 q, vec3 v){ return v + 2.*cross(q.xyz, cross(q.xyz, v) + q.w*v); }`;

/** All drones in two draw calls: the airframes, and their LED glow. */
export class DroneView {
  readonly group = new THREE.Group();
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly quat: THREE.InstancedBufferAttribute;
  private readonly led: THREE.InstancedBufferAttribute;
  private readonly shown: Float32Array;
  private readonly seed: Float32Array;
  private readonly glow: THREE.ShaderMaterial;
  private readonly swarm: Swarm;

  constructor(swarm: Swarm) {
    this.swarm = swarm;
    const n = swarm.n;
    const attribute = (size: number): THREE.InstancedBufferAttribute => new THREE.InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    this.at = attribute(3);
    this.quat = attribute(4);
    this.led = attribute(3);
    this.shown = new Float32Array(n * 3);
    this.seed = Float32Array.from({ length: n }, () => Math.random());
    const instanced = (base: THREE.BufferGeometry): THREE.InstancedBufferGeometry => {
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      for (const [name, a] of Object.entries(base.attributes)) g.setAttribute(name, a);
      g.setAttribute('at', this.at);
      g.setAttribute('quat', this.quat);
      g.setAttribute('led', this.led);
      g.instanceCount = n;
      return g;
    };
    const body = new THREE.Mesh(instanced(airframe()), new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute vec3 at, led; attribute vec4 quat; attribute float lit; varying vec3 vC;
        ${ROTATE}
        void main(){
          vec3 n = turn(quat, normal);
          // Carbon under a night sky, lit a little by its own LEDs.
          vec3 dark = vec3(.018,.022,.03)*(1.2+n.y) + led*.02;
          vC = mix(dark, led*1.6, lit);
          gl_Position = projectionMatrix*viewMatrix*vec4(at + turn(quat, position), 1.);
        }`,
      fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.); }',
    }));
    this.glow = new THREE.ShaderMaterial({
      uniforms: { pixel: { value: 1 / 1000 } },
      vertexShader: /* glsl */ `
        attribute vec3 at, led; varying vec2 vP; varying vec3 vC; uniform float pixel;
        void main(){
          vec4 p = viewMatrix*vec4(at,1.);
          // Never thinner than a few pixels, so distant drones do not flicker; dimmer instead.
          float least = -p.z*pixel*5.5, size = max(.62, least);
          float near = smoothstep(1.5, 9., -p.z);
          vP = position.xy*2.;
          vC = led*mix(.12, 1., near)*mix(1., .8, step(.62, least));
          p.xy += position.xy*2.*size;
          gl_Position = projectionMatrix*p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec3 vC;
        void main(){
          float r = length(vP); if (r > 1.) discard;
          float core = exp(-r*r*26.), halo = pow(1.-r, 3.)*.16;
          gl_FragColor = vec4(vC*(core*1.5+halo) + vec3(core*core)*dot(vC,vec3(.14)), 1.);
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    const halo = new THREE.Mesh(instanced(new THREE.PlaneGeometry(1, 1)), this.glow);
    halo.renderOrder = 5;
    body.frustumCulled = halo.frustumCulled = false;
    this.group.add(body, halo);
  }

  /** Copies the simulation and mixes the LEDs. `ahead` is the time since the last physics step. */
  update(dt: number, ahead: number, viewHeight: number, fov: number): void {
    const { swarm, shown } = this, { n, pos, vel, state, time: t } = swarm, f = swarm.formation;
    const at = this.at.array as Float32Array, led = this.led.array as Float32Array;
    this.glow.uniforms.pixel.value = Math.tan((fov * Math.PI) / 360) / viewHeight;
    (this.quat.array as Float32Array).set(swarm.quat);
    const blend = 1 - Math.exp(-dt * 3.2);
    const wave = swarm.morphLength ? swarm.morphTime / swarm.morphLength : 1;
    const settled = Math.max(0, 1 - Math.abs(wave - 1) * 3);
    for (let i = 0; i < n; i++) {
      const o = i * 3, s = state[i];
      for (let c = 0; c < 3; c++) at[o + c] = pos[o + c] + vel[o + c] * ahead;
      let r = 0.06, g = 0.16, b = 0.3, k = 1;
      if (s === FALLING || s === DOWN) {
        const on = (t * 2.2 + this.seed[i]) % 1 < 0.4;
        r = on ? 2.6 : 0.08; g = b = 0;
        shown[o] = r; shown[o + 1] = g; shown[o + 2] = b;
        if (s === DOWN && pos[o + 1] < 1) at[o + 1] += 0.08 * Math.sin(t * 1.6 + this.seed[i] * 9);
      } else {
        if (s === FLYING && f) {
          const j = swarm.slot[i], x = pos[o], y = pos[o + 1];
          r = f.color[j * 3]; g = f.color[j * 3 + 1]; b = f.color[j * 3 + 2];
          // Bands of light run through the figure; a bright one sweeps it on arrival.
          k = 1 + 0.28 * Math.sin(x * 0.09 + y * 0.07 - t * 2.4);
          k += settled * 1.5 * Math.exp(-(((x + y * 0.4) * 0.03 + 1.6 - wave * 1.6) ** 2) * 8);
          if (f.effect[j] === FLAME) k *= 0.75 + 0.6 * Math.abs(Math.sin(t * 17 + this.seed[i] * 40) * Math.sin(t * 7.3 + this.seed[i] * 20));
          else if (f.effect[j] === FLASH) k *= t % 1.2 < 0.15 ? 2.6 : 0.6;
        } else if (s === PARKED) k = 0.7 + 0.5 * Math.sin(t * 2.4 - Math.hypot(pos[o], pos[o + 2]) * 0.35);
        for (let c = 0; c < 3; c++) shown[o + c] += ((c === 0 ? r : c === 1 ? g : b) - shown[o + c]) * blend;
      }
      for (let c = 0; c < 3; c++) led[o + c] = shown[o + c] * k * 1.9;
    }
    this.at.needsUpdate = this.quat.needsUpdate = this.led.needsUpdate = true;
  }

  dispose(): void {
    for (const m of this.group.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.group.removeFromParent();
  }
}

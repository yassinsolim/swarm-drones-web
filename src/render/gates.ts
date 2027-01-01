import * as THREE from 'three';
import { GATES, GATE_IN, GATE_OUT } from '../fpv/course.ts';

const COLOURS = [[1, 0.36, 0.03], [0.02, 0.8, 1], [1, 0.05, 0.4], [0.1, 1, 0.35]];

/** Twelve neon hoops. The next one is bright and pulses, with chevrons that run through it. */
export class GateView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.ShaderMaterial[] = [];

  constructor() {
    const ring = new THREE.TorusGeometry((GATE_IN + GATE_OUT) / 2, (GATE_OUT - GATE_IN) / 2 * 0.42, 8, 6);
    const tube = new THREE.TorusGeometry(GATE_IN + 0.14, 0.1, 6, 6);
    const face = new THREE.CircleGeometry(GATE_IN + 0.1, 6);
    GATES.forEach((g, i) => {
      const [r, gr, b] = COLOURS[i % COLOURS.length];
      const uniforms = { tint: { value: new THREE.Vector3(r, gr, b) }, power: { value: 1 }, time: { value: 0 } };
      const gate = new THREE.Group();
      gate.position.set(...g.p);
      gate.lookAt(g.p[0] - g.dir[0], g.p[1] - g.dir[1], g.p[2] - g.dir[2]);
      const vertexShader = 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }';
      const neon = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: 'uniform vec3 tint; uniform float power; void main(){ gl_FragColor = vec4(tint*power*2.2+power*.25,1.); }' });
      const frame = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: 'uniform vec3 tint; uniform float power; void main(){ gl_FragColor = vec4(vec3(.012,.014,.02)+tint*power*.06,1.); }' });
      const veil = new THREE.ShaderMaterial({
        uniforms, vertexShader, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        fragmentShader: /* glsl */ `
          varying vec2 vP; uniform vec3 tint; uniform float power, time;
          void main(){
            float r = length(vP)/${GATE_IN.toFixed(1)}, next = smoothstep(.5,1.,power);
            float rings = smoothstep(.8,1.,sin(r*16.+time*7.))*smoothstep(.25,1.,r);
            gl_FragColor = vec4(tint*(pow(r,5.)*.10*power+rings*.10*next),1.);
          }`,
      });
      gate.add(new THREE.Mesh(ring, frame), new THREE.Mesh(tube, neon), new THREE.Mesh(face, veil));
      this.materials.push(neon);
      this.group.add(gate);
    });
  }

  update(time: number, next: number): void {
    this.materials.forEach((m, i) => {
      const ahead = (i - next + GATES.length) % GATES.length;
      m.uniforms.time.value = time;
      m.uniforms.power.value = ahead === 0 ? 1.15 + 0.35 * Math.sin(time * 7) : ahead === 1 ? 0.5 : 0.22;
    });
  }
}

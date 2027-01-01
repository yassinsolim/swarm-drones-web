import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const FILM = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, aspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }',
  fragmentShader: /* glsl */ `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float time, aspect;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      c *= 1.-smoothstep(.5,1.35,length((vUv-.5)*vec2(aspect,1.)))*.45;
      c = clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14), 0., 1.);
      gl_FragColor = vec4(c,1.);
      #include <colorspace_fragment>
      // Breaks up banding in the dark sky.
      gl_FragColor.rgb += (h(gl_FragCoord.xy+fract(time)*61.)-.5)/200.;
    }`,
};

export class Post {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly film: ShaderPass;
  private readonly renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, samples: number) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.34, 0.5, 0.7);
    this.film = new ShaderPass(FILM);
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.film);
  }

  resize(w: number, h: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    // Half-resolution bloom looks the same and costs a quarter.
    this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
    this.film.uniforms.aspect.value = w / h;
  }

  render(dt: number, time: number): void {
    this.film.uniforms.time.value = time;
    this.composer.render(dt);
  }
}

import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { PAD_PITCH, PAD_TOP } from '../swarm/swarm.ts';

const NOISE = /* glsl */ `
  float h1(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }`;

/** Colour of the night sky in direction d; the water uses it far away. */
const SKY = /* glsl */ `
  vec3 night(vec3 d){
    float y = max(d.y, 0.);
    vec3 c = mix(vec3(.011,.021,.045), vec3(.0016,.003,.011), pow(min(y*1.9,1.), .55));
    // City glow over the far shore.
    float town = pow(max(dot(normalize(vec2(d.x,d.z)+1e-5), vec2(0.,-1.)), 0.), 2.5);
    c += vec3(.075,.036,.018)*exp(-y*11.)*town + vec3(.016,.02,.034)*exp(-y*5.)*town;
    return c;
  }`;

/** Sky, stars, city, water and launch barge. */
export class Bay {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly wind = { value: 0 };
  private readonly water: Reflector;

  constructor(detail: number) {
    this.group.add(this.sky(), this.city(), this.barge());
    this.water = this.sea(detail);
    this.group.add(this.water);
  }

  update(time: number, wind: number): void {
    this.time.value = time;
    this.wind.value += (Math.min(wind / 15, 1.4) - this.wind.value) * 0.02;
  }

  resize(w: number, h: number, scale: number): void {
    this.water.getRenderTarget().setSize(Math.max(64, Math.round(w * scale)), Math.max(64, Math.round(h * scale)));
  }

  private sky(): THREE.Object3D {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
      uniforms: { time: this.time }, side: THREE.BackSide, depthWrite: false, depthTest: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*vec4(mat3(viewMatrix)*position, 1.); gl_Position.z = gl_Position.w*.9999; }',
      fragmentShader: /* glsl */ `
        varying vec3 vD; uniform float time;
        ${NOISE}${SKY}
        void main(){
          vec3 d = normalize(vD); vec3 c = night(d);
          // Stars live on the faces of a cube, so they keep an even density.
          vec3 a = abs(d); vec2 f = a.x>a.y&&a.x>a.z ? d.yz/a.x : a.y>a.z ? d.xz/a.y+7. : d.xy/a.z+19.;
          vec2 g = f*90., id = floor(g); float r = h1(id);
          vec2 o = fract(g)-.5-.35*(vec2(h1(id+3.1),h1(id+7.7))*2.-1.);
          float s = step(.972,r)*smoothstep(.13,.0,length(o))*(.25+2.2*pow(h1(id+1.7),6.));
          s *= .8+.2*sin(time*(1.+r*3.)+r*300.);
          c += s*mix(vec3(.6,.75,1.),vec3(1.,.85,.65),h1(id+5.))*smoothstep(.03,.28,d.y)*.6;
          gl_FragColor = vec4(c,1.);
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    return mesh;
  }

  private city(): THREE.Object3D {
    const COUNT = 420;
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    const mesh = new THREE.InstancedMesh(box, new THREE.ShaderMaterial({
      uniforms: { time: this.time },
      vertexShader: /* glsl */ `
        varying vec3 vP, vN, vW; flat varying float vS; varying vec3 vSize;
        void main(){
          vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vP = position*vSize; vN = normal; vS = fract(instanceMatrix[3].x*.137+instanceMatrix[3].z*.071);
          vec4 w = instanceMatrix*vec4(position,1.); vW = w.xyz;
          gl_Position = projectionMatrix*viewMatrix*w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP, vN, vW; flat varying float vS; varying vec3 vSize; uniform float time;
        ${NOISE}
        void main(){
          vec3 haze = vec3(.028,.022,.027);
          vec3 c = vec3(.005,.007,.012);
          if (abs(vN.y) < .5) {
            float u = abs(vN.x) > .5 ? vP.z : vP.x;
            vec2 cell = vec2(u/3.4+50., vP.y/4.2), id = floor(cell), f = fract(cell);
            float r = h1(id+vS*71.), on = step(.56+.25*vS, r);
            float pane = smoothstep(.1,.25,f.x)*smoothstep(.9,.75,f.x)*smoothstep(.15,.3,f.y)*smoothstep(.85,.7,f.y);
            // Fade windows to their mean where they get smaller than a pixel.
            float blur = clamp(max(fwidth(cell.x),fwidth(cell.y))*1.3-.2, 0., 1.);
            vec3 lamp = mix(vec3(1.,.55,.22), vec3(.55,.75,1.), step(.72, h1(id+9.)));
            c += lamp*mix(on*pane*(.3+.9*h1(id+4.)), .16, blur)*.3;
            c += vec3(1.,.5,.2)*exp(-vP.y*.2)*.07;
          }
          c = mix(c, haze, smoothstep(330., 900., length(vW.xz))*.8);
          gl_FragColor = vec4(c,1.);
        }`,
    }), COUNT);
    // A fixed seed keeps the skyline the same on every visit.
    let seed = 11;
    const rand = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0);
    const beacons: number[] = [];
    for (let i = 0; i < COUNT; i++) {
      const far = i % 3, a = -Math.PI / 2 + (rand() - 0.5) * 3.0, r = 350 + far * 75 + rand() * 50;
      const middle = Math.exp(-(((a + Math.PI / 2 - 0.25) / 0.34) ** 2)) + 0.7 * Math.exp(-(((a + Math.PI / 2 + 0.6) / 0.22) ** 2));
      const tall = 6 + rand() * 14 + middle * (14 + rand() ** 2 * 74) * (0.7 + far * 0.25);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      m.compose(new THREE.Vector3(x, 0.5, z), q.setFromAxisAngle(yAxis, -a + Math.PI / 2), new THREE.Vector3(10 + rand() * 16, tall, 10 + rand() * 12));
      mesh.setMatrixAt(i, m);
      if (tall > 58) beacons.push(x, tall + 2, z);
    }
    mesh.frustumCulled = false;
    const lights = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(beacons, 3)), new THREE.ShaderMaterial({
      uniforms: { time: this.time },
      vertexShader: 'varying float vS; void main(){ vS = position.x; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); gl_PointSize = 4.; }',
      fragmentShader: 'varying float vS; uniform float time; void main(){ float r = length(gl_PointCoord-.5); gl_FragColor = vec4(vec3(2.4,.12,.05)*smoothstep(.5,.1,r)*(.15+.85*smoothstep(.3,1.,sin(time*1.9+vS))),1.); }',
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    const shore = new THREE.Mesh(new THREE.RingGeometry(338, 700, 96, 1, Math.PI / 2 - 1.75, 3.5), new THREE.MeshBasicMaterial({ color: 0x030406, side: THREE.DoubleSide }));
    shore.rotation.x = Math.PI / 2;
    shore.position.y = 0.6;
    shore.scale.y = -1;
    const group = new THREE.Group();
    group.add(mesh, lights, shore);
    return group;
  }

  private barge(): THREE.Object3D {
    const SIDE = Math.ceil(Math.sqrt(512)) * PAD_PITCH + 4;
    return new THREE.Mesh(new THREE.BoxGeometry(SIDE, PAD_TOP, SIDE).translate(0, PAD_TOP / 2, 0), new THREE.ShaderMaterial({
      uniforms: { time: this.time },
      vertexShader: 'varying vec3 vP, vN; void main(){ vP = position; vN = normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        #define SIDE ${SIDE.toFixed(2)}
        #define PITCH ${PAD_PITCH.toFixed(2)}
        varying vec3 vP, vN; uniform float time;
        float line(float v, float w){ float d = abs(fract(v-.5)-.5), f = fwidth(v); return (1.-smoothstep(w, w+f*1.5, d))*clamp(w*2.5/f, 0., 1.); }
        void main(){
          vec3 c = vec3(.006,.008,.012);
          vec2 p = vP.xz; float edge = max(abs(p.x),abs(p.y)), r = length(p);
          if (vN.y > .5) {
            float pulse = .55+.45*sin(time*2.4-r*.35);
            float grid = max(line(p.x/PITCH, .025), line(p.y/PITCH, .025))*step(edge, SIDE/2.-1.6);
            c += vec3(.02,.3,.5)*grid*(.25+.5*pulse);
            c += vec3(.9,.34,.05)*(1.-smoothstep(.05,.25,abs(edge-SIDE/2.+.9)))*.9;
            c += vec3(.02,.35,.55)*(1.-smoothstep(.04,.2,abs(r-5.)))*.5;
          } else c += vec3(.8,.3,.05)*smoothstep(.25,.0,abs(vP.y-.75))*.7;
          gl_FragColor = vec4(c,1.);
        }`,
    }));
  }

  private sea(detail: number): Reflector {
    const shader = {
      name: 'Water',
      uniforms: { tDiffuse: { value: null }, textureMatrix: { value: null }, color: { value: null }, time: { value: 0 }, wind: { value: 0 } },
      vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv = textureMatrix*vec4(position,1.); vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float time, wind; varying vec4 vUv; varying vec3 vW;
        ${NOISE}${SKY}
        vec2 slope(vec2 p){
          vec2 e = vec2(.35,0.); float s = 1.+wind*.6;
          #define W(q) (n2((q)*.16+vec2(time*.5*s,time*.22))*1.6+n2((q)*.47-vec2(time*.7*s,-time*.5))*.7+n2((q)*1.3+vec2(time*1.1,time*.9))*.3)
          float a = W(p);
          return vec2(W(p+e.xy)-a, W(p+e.yx)-a)/e.x;
        }
        void main(){
          vec3 to = cameraPosition-vW; float d = length(to); vec3 v = to/d;
          vec2 n = slope(vW.xz)*(1.+wind)*exp(-d*.0035);
          vec3 up = normalize(vec3(-n.x*.14, 1., -n.y*.14));
          float fresnel = .03+.97*pow(1.-max(dot(up,v),0.), 5.);
          vec2 uv = vUv.xy/vUv.w, shift = n*vec2(.012,.05);
          // Waves smear reflections towards the viewer.
          vec3 c = vec3(0.); float sum = 0., smear = .010+.012*wind;
          for (int i = -3; i <= 3; i++) {
            float k = float(i), w = exp(-k*k*.18);
            c += texture2D(tDiffuse, clamp(uv+shift*(1.+.25*k)+vec2(0.,k*smear),.002,.998)).rgb*w; sum += w;
          }
          c = c/sum*(fresnel*.7+.42) + vec3(.0012,.0035,.0065);
          c = mix(c, night(normalize(vec3(-v.x,.01,-v.z))), smoothstep(500., 1500., d));
          gl_FragColor = vec4(c,1.);
        }`,
    };
    const water = new Reflector(new THREE.PlaneGeometry(4000, 4000), { shader, textureWidth: 64, textureHeight: 64, multisample: detail > 1 ? 4 : 0, clipBias: 0 });
    water.rotation.x = -Math.PI / 2;
    // Reflector copies the uniforms, so share the clock afterwards.
    const u = (water.material as THREE.ShaderMaterial).uniforms;
    u.time = this.time;
    u.wind = this.wind;
    return water;
  }
}

import * as THREE from "three";
import { loadTexture } from "./util";

const FS = `varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}`;
const quad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2));
export const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
quad.frustumCulled = false;
/** Run one full-screen shader into rt (null: the canvas). */
export const pass = (r: THREE.WebGLRenderer, m: THREE.Material, rt: THREE.WebGLRenderTarget | null) => {
  quad.material = m;
  r.setRenderTarget(rt);
  r.render(quad, ortho);
};
type Uniforms = Record<string, THREE.IUniform>;
export const full = (uniforms: Uniforms, fragmentShader: string, o: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ uniforms, vertexShader: FS, fragmentShader, depthTest: false, depthWrite: false, ...o });
/** Room photos are stored as log-encoded 8-bit; this brings back the real brightness. */
const DEC = `vec3 dec(vec3 c){return (exp2(c*10.)-1.)/16.;}`;

/** Late afternoon in a cellar room. All look settings in one place. */
const LOOK = {
  turn: 0.14 /* rotates the room, 0..1 */,
  sun: [-0.42, 0.62, -0.66],
  sunColor: [1, 0.66, 0.34],
  sunPower: 15,
  fill: 0.8,
  exposure: 0.4,
  eye: 15,
  radius: 240 /* centre height and size of the dome the room photo sits on */,
  fov: 26,
  dim: 0.6,
  wide: 2,
  knee: 2 /* room brightness; how many times more of it shows; highlight roll-off */,
  blur: 0.45,
  glow: 0.12,
  glowFrom: 1.1,
  vignette: 0.3,
  grade: [1.8, 0.66, 0.24, 0.42] /* room tint rgb, amount */,
  shade: [0.02, 0.006, 0.004] /* colour of the deepest shadow */,
} as const;

export type Stage = Awaited<ReturnType<typeof createStage>>;

/** Renderer: real room light, lens blur, glow, film grain. */
export async function createStage(canvas: HTMLCanvasElement) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.autoClear = false;
  r.info.autoReset = false;
  const low = matchMedia("(pointer: coarse)").matches || innerWidth <= 760,
    [te, tr] = await Promise.all([loadTexture("room-light"), loadTexture("room")]);
  tr.wrapS = THREE.RepeatWrapping;
  tr.generateMipmaps = false;
  tr.minFilter = THREE.LinearFilter;
  te.wrapS = THREE.RepeatWrapping;
  const gr = new THREE.Vector4(...LOOK.grade),
    envRT = new THREE.WebGLRenderTarget(1024, 512, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      depthBuffer: false,
    });
  envRT.texture.wrapS = THREE.RepeatWrapping;
  envRT.texture.mapping = THREE.EquirectangularReflectionMapping;
  pass(
    r,
    full(
      { t: { value: te }, o: { value: LOOK.turn }, g: { value: gr } },
      `uniform sampler2D t;uniform float o;uniform vec4 g;varying vec2 u;${DEC}void main(){vec3 c=dec(texture2D(t,vec2(u.x+o,u.y)).rgb);gl_FragColor=vec4(mix(c,dot(c,vec3(.3,.55,.15))*g.rgb,g.a),1.);}`,
    ),
    envRT,
  );
  const pm = new THREE.PMREMGenerator(r),
    scene = new THREE.Scene(),
    front = new THREE.Scene(),
    cam = new THREE.PerspectiveCamera(LOOK.fov, 1, 0.5, 900),
    mir = new THREE.PerspectiveCamera();
  scene.environment = pm.fromEquirectangular(envRT.texture).texture;
  scene.environmentIntensity = LOOK.fill;
  const L = new THREE.Vector3(...LOOK.sun).normalize();
  const G: Uniforms = {
    uEnv: { value: envRT.texture },
    uRoom: { value: tr },
    uOff: { value: LOOK.turn },
    uDome: { value: new THREE.Vector4(0, LOOK.eye, 0, LOOK.radius) },
    uB: { value: null },
    uA: { value: null },
    uVP: { value: new THREE.Matrix4() },
    uT: { value: 0 },
    uMir: { value: null },
    uMVP: { value: new THREE.Matrix4() },
    uCau: { value: null },
    uCauM: { value: new THREE.Vector4(0, 0, 20, 0) },
    uRes: { value: new THREE.Vector2() },
    uJit: { value: new THREE.Vector2() },
    uDim: { value: LOOK.dim },
    uGr: { value: gr },
    uKn: { value: LOOK.knee },
    uZo: { value: LOOK.wide },
  };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1, 64, 48),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: G,
      vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
      fragmentShader: `varying vec3 w;${ROOM}void main(){gl_FragColor=vec4(bgd(normalize(w-uDome.xyz)),4000.);}`,
    }),
  );
  dome.scale.setScalar(LOOK.radius);
  dome.position.y = LOOK.eye;
  dome.renderOrder = -9;
  scene.add(dome);
  const sun = new THREE.DirectionalLight(new THREE.Color(...LOOK.sunColor), LOOK.sunPower);
  sun.position.copy(L).multiplyScalar(90);
  sun.castShadow = true;
  sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -46;
  sc.right = 46;
  sc.top = 46;
  sc.bottom = -46;
  sc.near = 10;
  sc.far = 190;
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.06;
  scene.add(sun);
  const rt = (s: number, m?: number) =>
    new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: s, depthBuffer: !!m });
  const A = rt(4, 1),
    B = rt(0),
    C = rt(0, 1),
    H1 = rt(0),
    H2 = rt(0),
    D1 = rt(0),
    D2 = rt(0),
    M = new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
  G.uB.value = B.texture;
  G.uA.value = A.texture;
  G.uMir.value = M.texture;
  const dof = full(
    {
      t: { value: A.texture },
      px: { value: new THREE.Vector2() },
      uF: { value: 70 },
      uK: { value: 1 },
      uM: { value: 16 },
      uN: { value: 0 },
    },
    `uniform sampler2D t;uniform vec2 px;uniform float uF,uK,uM,uN;varying vec2 u;
  float coc(float z){return clamp(abs(1.-uF/z)*uK,0.,uM);}
  void main(){vec4 c=texture2D(t,u);float cc=coc(c.a),zc=c.a;vec3 s=mix(c.rgb,min(c.rgb,vec3(3.)),min(cc,1.));float W=1.,r=.6,a=(h(gl_FragCoord.xy)+uN)*6.283;
   for(int i=0;i<TAPS;i++){a+=2.399963;r+=uM/float(TAPS)*(.35+1.3*float(i)/float(TAPS));vec4 q=texture2D(t,u+vec2(cos(a),sin(a))*r*px);float k=coc(q.a);if(q.a>zc)k=min(k,cc*2.);q.rgb=min(q.rgb,vec3(3.));float m=smoothstep(r-1.,r+1.,k);s+=mix(s/W,q.rgb,m);W+=1.;}
   gl_FragColor=vec4(s/W,zc);}`.replace(
      "uniform sampler2D t;",
      "uniform sampler2D t;float h(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}",
    ),
    { defines: { TAPS: low ? 20 : 44 } },
  );
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    full({ t: { value: B.texture } }, `uniform sampler2D t;varying vec2 u;void main(){gl_FragColor=texture2D(t,u);}`),
  );
  base.frustumCulled = false;
  base.renderOrder = -10;
  front.add(base);
  const blur = full(
    { t: { value: null }, d: { value: new THREE.Vector2() }, th: { value: 0 } },
    `uniform sampler2D t;uniform vec2 d;uniform float th;varying vec2 u;void main(){vec3 s=vec3(0);float W=0.;for(int i=-9;i<=9;i++){float f=float(i),w=exp(-f*f/34.);vec3 c=texture2D(t,u+d*f).rgb;if(th>0.){float m=max(c.r,max(c.g,c.b));c*=smoothstep(th*.6,th*2.2,m);c=min(c,vec3(9.));}s+=c*w;W+=w;}gl_FragColor=vec4(s/W,1.);}`,
  );
  /* average the last frames: smooth edges from one ray per pixel. Each pixel first looks up where it was one frame ago: glass pixels move with the glass, the rest with the camera */
  const taa = full(
    {
      t: { value: C.texture },
      h: { value: null },
      k: { value: 0.1 },
      IV: { value: new THREE.Matrix4() },
      PV: { value: new THREE.Matrix4() },
      GI: { value: new THREE.Matrix4() },
      GP: { value: new THREE.Matrix4() },
      cp: { value: new THREE.Vector3() },
      gc: { value: new THREE.Vector3() },
      ga: { value: new THREE.Vector3(0, 1, 0) },
    },
    `uniform sampler2D t,h;uniform float k;uniform mat4 IV,PV,GI,GP;uniform vec3 cp,gc,ga;varying vec2 u;vec3 e(vec3 c){return c/(1.+dot(c,vec3(.3,.59,.11)));}
  vec3 old(vec2 q,vec2 s){vec2 x=q*s,c=floor(x-.5)+.5,f=x-c,w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w=w1+w2,a=(c-1.)/s,b=(c+w2/w)/s,d=(c+2.)/s;
   vec4 r=vec4(e(texture2D(h,vec2(b.x,a.y)).rgb),1.)*w.x*w0.y+vec4(e(texture2D(h,vec2(a.x,b.y)).rgb),1.)*w0.x*w.y+vec4(e(texture2D(h,b).rgb),1.)*w.x*w.y+vec4(e(texture2D(h,vec2(d.x,b.y)).rgb),1.)*w3.x*w.y+vec4(e(texture2D(h,vec2(b.x,d.y)).rgb),1.)*w.x*w3.y;return r.rgb/r.a;}
  void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(t,0)-1;vec4 c0=texelFetch(t,p,0);vec3 c=e(c0.rgb),a=c,b=c,g=vec3(0);float gl=c0.a;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec4 q4=texelFetch(t,clamp(p+ivec2(x,y),ivec2(0),m),0);vec3 q=e(q4.rgb);gl=min(gl,q4.a);a=min(a,q);b=max(b,q);g+=q*float((2-abs(x))*(2-abs(y)))/16.;}
   vec4 f=IV*vec4(u*2.-1.,1.,1.);vec3 d=normalize(f.xyz/f.w-cp),w;if(gl<0.){vec3 n=gc-cp;n=normalize(n-ga*dot(n,ga));w=(GP*(GI*vec4(cp+d*dot(gc-cp,n)/dot(d,n),1.))).xyz;}else w=cp+d*c0.a;
   vec4 z=PV*vec4(w,1.);vec2 q=z.xy/z.w*.5+.5,i=step(vec2(0.),q)*step(q,vec2(1.));float kk=i.x*i.y>.5?k:1.;
   vec3 o=old(q,vec2(m+1)),l=clamp(o,a,b);c=mix(c,g,smoothstep(.04,.3,length(o-l))*.7);c=mix(l,c,kk);gl_FragColor=vec4(c/max(1.-dot(c,vec3(.3,.59,.11)),.02),1.);}`,
  );
  let fr = 0,
    h1 = H1,
    h2 = H2;
  /* Halton sequence: where in the pixel this frame looks */ const hal = (i: number, b: number) => {
    let f = 1,
      r = 0;
    while (i) {
      f /= b;
      r += f * (i % b);
      i = Math.floor(i / b);
    }
    return r - 0.5;
  };
  const fin = full(
    {
      t: { value: C.texture },
      b: { value: D2.texture },
      uE: { value: LOOK.exposure },
      uT: G.uT,
      uG: { value: LOOK.glow },
      uTint: { value: new THREE.Vector3(...LOOK.shade) },
      uAs: { value: 1 },
      uV: { value: LOOK.vignette },
      uLeft: { value: new THREE.Vector4(0, 0, 0, 0) },
    },
    `uniform sampler2D t,b;uniform float uE,uT,uG,uAs,uV;uniform vec3 uTint;uniform vec4 uLeft;varying vec2 u;
  vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
  void main(){vec3 c=texture2D(t,u).rgb;c+=texture2D(b,u).rgb*uG;c*=uE;
   vec2 p=(u-.5)*vec2(uAs,1.)/max(1.,uAs*.75);float v=smoothstep(.28,.95,length(p));c=mix(c,c*vec3(.62,.44,.40)+uTint*.12,v*uV);
   float l=uLeft.w*(1.-smoothstep(uLeft.x,uLeft.y,uLeft.z>.5?1.-u.y:u.x));c=mix(c,c*.34+uTint*.35,l);
   c=aces(c);c=uTint+c*(1.-uTint);c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
   float n=fract(sin(dot(gl_FragCoord.xy+fract(uT*7.)*91.,vec2(12.9898,78.233)))*43758.5453)-.5;gl_FragColor=vec4(c+n*.022,1.);}`,
  );
  const pVP = new THREE.Matrix4(),
    pG = new THREE.Matrix4();
  const st = {
    r,
    scene,
    front,
    cam,
    L,
    G,
    low,
    fin,
    glass: null as THREE.Matrix4 | null /* where the glass is, so its pixels can be followed between frames */,
    table: null as THREE.Object3D | null,
    mirror: [] as THREE.Object3D[] /* only drawn in the table's reflection */,
    caustics: null as ((r: THREE.WebGLRenderer) => void) | null,
    w: 1,
    h: 1,
    W: 1,
    H: 1,
    tall: false,
    focus: 70,
    q: 1 /* share of the full resolution that is drawn; the canvas itself keeps its size */,
    n: 0,
    ms: 16,
    was: Infinity /* frames since q changed, average frame time, the average before q changed */,
    /* call before drawing: changing the size of a canvas clears it */
    size() {
      const w = innerWidth,
        h = canvas.clientHeight || innerHeight,
        d = Math.min(devicePixelRatio, low ? 1.6 : 1.5),
        W = Math.round(w * d * st.q),
        H = Math.round(h * d * st.q);
      if (w === st.w && h === st.h && W === st.W) return;
      st.w = w;
      st.h = h;
      st.tall = w / h <= (w <= 760 ? 1 : 0.8);
      r.setPixelRatio(1);
      r.setSize(Math.round(w * d), Math.round(h * d), false);
      [A, B, C].forEach((t) => t.setSize(W, H));
      const k = 8;
      [D1, D2].forEach((t) => t.setSize(Math.ceil(W / k), Math.ceil(H / k)));
      M.setSize(Math.ceil(W / (low ? 3 : 2.5)), Math.ceil(H / (low ? 3 : 2.5)));
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
      G.uRes.value.set(W, H);
      fin.uniforms.uAs.value = w / h;
      dof.uniforms.px.value.set(1 / W, 1 / H);
      st.W = W;
      st.H = H;
    },
    view(x: number, y: number) {
      cam.setViewOffset(st.w, st.h, -x * st.w, -y * st.h, st.w, st.h);
    },
    render(t: number, dt: number) {
      G.uT.value = t;
      cam.updateMatrixWorld();
      G.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      mir.position.set(cam.position.x, -cam.position.y, cam.position.z);
      const f = cam.getWorldDirection(new THREE.Vector3());
      mir.up.set(0, -1, 0);
      mir.lookAt(mir.position.x + f.x, mir.position.y - f.y, mir.position.z + f.z);
      mir.projectionMatrix.copy(cam.projectionMatrix);
      mir.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
      mir.updateMatrixWorld();
      G.uMVP.value.multiplyMatrices(mir.projectionMatrix, mir.matrixWorldInverse);
      st.caustics?.(r);
      const tab = st.table;
      if (tab) {
        tab.visible = false;
        st.mirror.forEach((m) => (m.visible = true));
        r.setRenderTarget(M);
        r.clear();
        r.render(scene, mir);
        tab.visible = true;
        st.mirror.forEach((m) => (m.visible = false));
      }
      r.setRenderTarget(A);
      r.clear();
      r.render(scene, cam);
      const s = (st.H / 900) * LOOK.blur;
      dof.uniforms.uF.value = st.focus;
      dof.uniforms.uK.value = 34 * s;
      dof.uniforms.uM.value = (low ? 15 : 19) * s;
      dof.uniforms.uN.value = (fr * 0.618034) % 1;
      pass(r, dof, B);
      G.uJit.value.set(hal((fr % 16) + 1, 2), hal((fr % 16) + 1, 3));
      r.setRenderTarget(C);
      r.clear();
      r.render(front, cam);
      const X = taa.uniforms,
        gm = st.glass;
      X.IV.value.copy(G.uVP.value).invert();
      X.PV.value.copy(fr ? pVP : G.uVP.value);
      X.cp.value.copy(cam.position);
      if (gm) {
        X.GI.value.copy(gm).invert();
        X.GP.value.copy(fr ? pG : gm);
        X.gc.value.set(0, 12, 0).applyMatrix4(gm);
        X.ga.value.setFromMatrixColumn(gm, 1);
        pG.copy(gm);
      }
      pVP.copy(G.uVP.value);
      X.h.value = h1.texture;
      taa.uniforms.k.value = fr++ ? 0.1 : 1;
      h2.setSize(st.W, st.H); /* h1 keeps the last frame, so a new size does not show as noise */
      pass(r, taa, h2);
      [h1, h2] = [h2, h1];
      fin.uniforms.t.value = h1.texture;
      blur.uniforms.t.value = h1.texture;
      blur.uniforms.th.value = LOOK.glowFrom;
      blur.uniforms.d.value.set(1.25 / D1.width, 0);
      pass(r, blur, D1);
      blur.uniforms.t.value = D1.texture;
      blur.uniforms.th.value = 0;
      blur.uniforms.d.value.set(0, 1.25 / D1.height);
      pass(r, blur, D2);
      pass(r, fin, null);
      /* slow machine: draw fewer pixels from the next frame on. If that does not help at 30 fps (phones saving battery), go back */
      if (dt > 0 && !document.hidden && t > 1) {
        st.ms += (dt * 1000 - st.ms) * 0.05;
        if (++st.n === 50 && st.ms > st.was * 0.9 && st.ms < 36) {
          st.q /= 0.7;
          st.n = -Infinity;
        } else if (st.n > 50 && st.ms > 25 && st.q > 0.5) {
          st.was = st.ms;
          st.q *= 0.7;
          st.n = 0;
        }
      }
    },
  };
  st.size();
  return st;
}

/* what a ray sees when it leaves towards the room */
export const ROOM = `uniform sampler2D uRoom,uEnv;uniform float uOff,uDim,uKn,uZo;uniform vec4 uDome,uGr;${DEC}
vec2 eq(vec3 d){return vec2(atan(d.z,d.x)*.15915494+.5,asin(clamp(d.y,-1.,1.))*.31830989+.5);}
/* uZo: whole number, shows that many times more of the room, as if it were deeper */
vec3 bgd(vec3 d){vec2 e=(eq(d)-vec2(.25,.5))*uZo+vec2(.25,.5);vec3 c=dec(textureLod(uRoom,vec2(e.x+uOff,e.y),0.).rgb)*uDim;float l=dot(c,vec3(.3,.55,.15));return mix(c,l*uGr.rgb,uGr.a)/(1.+l/uKn);}
vec3 bg(vec3 o,vec3 d){vec3 q=o-uDome.xyz;float b=dot(q,d),c=dot(q,q)-uDome.w*uDome.w;return bgd(normalize(q+d*(-b+sqrt(max(b*b-c,0.)))));}
vec3 env(vec3 d,float l){return textureLod(uEnv,eq(d),l).rgb;}
vec3 lim(vec3 c,float m){return c*min(1.,m/max(max(c.r,max(c.g,c.b)),1e-4));}
/* a thin rope of wine, radius r, colour s */
vec3 jetc(vec3 n,vec3 v,float r,vec3 s){float nv=clamp(-dot(n,v),0.,1.);vec3 t=refract(v,n,.746);float L=2.*r*max(-dot(n,t),.05);vec3 n2=normalize(n+t*2.*max(-dot(n,t),0.)),e=refract(t,-n2,1.34);if(dot(e,e)<.1)e=reflect(t,-n2);
 return env(normalize(e),3.)*exp(-s*L)+lim(env(reflect(v,n),1.5),9.)*(.02+.98*pow(1.-nv,5.));}`;

/* keep the distance to the camera in alpha, for lens blur and for the glass */
type Compile = THREE.Material["onBeforeCompile"];
export function keepDistance<M extends THREE.Material>(m: M, key = "", fn?: (s: Parameters<Compile>[0]) => void) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      "#include <opaque_fragment>\ngl_FragColor.a=length(vViewPosition);",
    );
    fn?.(s);
  };
  /* three reuses a program for materials it cannot tell apart, so name the special ones */ m.customProgramCacheKey =
    () => key;
  return m;
}
/** Drawn over the picture without touching the distance kept in alpha. */
export const GHOST: THREE.ShaderMaterialParameters = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

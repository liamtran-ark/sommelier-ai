import * as THREE from "three";
import { GHOST, ROOM, full, ortho, pass, type Stage } from "./stage";
import { clamp } from "./util";

/** Inside of the bowl in cm: bottom, widest point, rim. */
export const BOWL = {
  yi: 9.6,
  yc: 14.4,
  a: 4.75,
  b: 4.8,
  yt: 22.4,
  rt: 3.35,
  /** Point [radius, height] on the inner wall, u 0 (bottom) to 1 (rim). */
  at(u: number) {
    const k = 0.55;
    if (u < k) {
      const t = ((u / k) * Math.PI) / 2;
      return [this.a * Math.sin(t), this.yc - this.b * Math.cos(t)];
    }
    const s = (u - k) / (1 - k);
    return [this.a - (this.a - this.rt) * Math.pow(s, 1.75), this.yc + (this.yt - this.yc) * s];
  },
};
/* size of the cross-section texture: radius, lowest y, height, pixels */
const RM = 5.2,
  Y0 = -0.3,
  YH = 23.3,
  SW = 128,
  SH = 512;
/** Cross-section of the glass: outer wall and inner wall. */
function outline() {
  const B = BOWL,
    V = (r: number, y: number) => new THREE.Vector2(Math.max(r, 0), y),
    P = [
      V(3.98, 0.12),
      V(3.9, 0.2),
      V(3.5, 0.27),
      V(2.5, 0.42),
      V(1.3, 0.68),
      V(0.72, 1.1),
      V(0.46, 1.8),
      V(0.35, 3),
      V(0.32, 5),
      V(0.34, 7),
      V(0.46, 8.2),
      V(0.8, 8.92),
    ],
    I: THREE.Vector2[] = [];
  for (let i = 6; i <= 64; i += 2) {
    const u = i / 64,
      [r, y] = B.at(u),
      n = u < 0.55 ? ((u / 0.55) * Math.PI) / 2 : Math.PI / 2;
    P.push(V(r + 0.085 * Math.sin(n) + 0.012, y - 0.3 * Math.cos(n)));
  }
  const O = [V(0, 0), V(3.82, 0), V(3.95, 0.04), ...new THREE.SplineCurve(P).getPoints(150)];
  for (let i = 0; i <= 72; i++) {
    const [r, y] = B.at(i / 72);
    I.push(V(r, y));
  }
  return [O, I];
}
/** Distance to both walls for every point of the cross-section, so a shader can walk light through the glass. */
function createDistanceTexture() {
  const [O, I] = outline(),
    yt = BOWL.yt,
    po = [...O.map((v) => [v.x, v.y]), [O[O.length - 1].x, yt], [0, yt]],
    pi = [...I.map((v) => [v.x, v.y]), [I[I.length - 1].x, yt + 7], [0, yt + 7]],
    data = new Uint16Array(SW * SH * 2),
    h = THREE.DataUtils.toHalfFloat;
  const D = (P: number[][], x: number, y: number) => {
    let m = 1e9,
      s = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const ax = P[j][0],
        ay = P[j][1],
        bx = P[i][0],
        by = P[i][1],
        ex = bx - ax,
        ey = by - ay,
        l = ex * ex + ey * ey;
      if (ay > y !== by > y && x < (ex * (y - ay)) / (ey || 1e-9) + ax) s = !s;
      if (ax < 1e-6 && bx < 1e-6) continue;
      let t = l ? ((x - ax) * ex + (y - ay) * ey) / l : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - ax - ex * t,
        dy = y - ay - ey * t,
        d = dx * dx + dy * dy;
      if (d < m) m = d;
    }
    return Math.sqrt(m) * (s ? -1 : 1);
  };
  for (let j = 0; j < SH; j++)
    for (let i = 0; i < SW; i++) {
      const x = ((i + 0.5) / SW) * RM,
        y = Y0 + ((j + 0.5) / SH) * YH,
        k = (j * SW + i) * 2;
      data[k] = h(D(po, x, y));
      data[k + 1] = h(D(pi, x, y));
    }
  const t = new THREE.DataTexture(data, SW, SH, THREE.RGFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { sdf: t, outer: O };
}
const TRACE =
  `uniform sampler2D uSdf;uniform float uLv,uSpin,uTm,uFilm,uFy,uWine;uniform vec2 uSl;uniform vec3 uHit,uSig,uAdd,uJs;uniform vec4 uJet;uniform mat3 uN;
vec2 S(float r,float y){return textureLod(uSdf,vec2(abs(r)/${RM.toFixed(2)},(y-(${Y0.toFixed(2)}))/${YH.toFixed(2)}),0.).rg;}
float H(vec2 q,float w){float r2=dot(q,q),y=uLv+dot(q,uSl)+uSpin*.034*(r2-9.);
 if(uHit.z>.001){vec2 e=q-uHit.xy;float d=length(e);y+=uHit.z*(.17*cos(d*3.4-uTm*15.)*exp(-d*.55)-.26*exp(-d*d*2.2));}
 if(uSpin>.004)y+=uSpin*.15*sin(atan(q.y,q.x)*3.-uTm*9.)*sqrt(r2)*.21;
 return y+.10*exp(-max(w,0.)*8.);}
vec3 Hn(vec3 p,float w){vec2 q=p.xz;float e=.05,h=H(q,w);vec2 o=normalize(q+1e-4);float ex=q.x>0.?-e:e,ez=q.y>0.?-e:e;vec3 n=vec3(-(H(q+vec2(ex,0),w)-h)/ex,1.,-(H(q+vec2(0,ez),w)-h)/ez);n.xz-=o*.8*exp(-max(w,0.)*8.);return normalize(n);}
vec3 Sn(vec3 p,int k){float r=length(p.xz),e=p.y>11.&&p.y<21.5?.16:.05,a=S(r+.045,p.y)[k]-S(r-.045,p.y)[k],b=S(r,p.y+e)[k]-S(r,p.y-e)[k];vec2 n=normalize(vec2(a/.09,b/(2.*e))+1e-6);vec2 q=p.xz/max(r,1e-4)*n.x;return vec3(q.x,n.y,q.y);}
/* what the swirl leaves on the wall: the film pulls back in arches, fine legs run down from where the arches meet */
float tear(float a,float y){if(y>uFy+.2||y<uFy-7.)return 0.;float c=a*23./6.2832+23.,id=floor(c),v=0.,m=9.;
 for(int k=-1;k<2;k++){float i=mod(id+float(k),23.),h=fract(sin(i*91.7+3.)*437.5),g=fract(h*57.3),q=fract(h*7.31);if(fract(h*23.7)<.34)continue;float x=(c-id-float(k)-.5-(g-.5)*.8)*1.2+.03*sin(y*1.3+h*30.)+.02*sin(y*3.1+h*70.),b=uFy-.6-(1.2+5.*h)*(.35+.65*uFilm),w=(.017+.018*q)*(1.+.7*smoothstep(b+1.2,b,y));m=min(m,abs(x));
  v+=(exp(-x*x/(w*w))*smoothstep(b-.03,b+.12,y)*smoothstep(uFy-.2-g,uFy-1.-1.6*g,y)+.35*smoothstep(.06,.0,length(vec2(x,(y-b-.06)*.5))))*(.14+.42*q);}
 float r=(y-uFy+.12+.36*exp(-m*m*5.))/.06;return v+.05*exp(-r*r);}` +
  `
const float N1[4]=float[4](1.,1.5,1.34,1.);
/* m: 0 outside, 1 glass, 2 wine, 3 air in the bowl */
void trace(inout vec3 p,inout vec3 d,int m,bool look,out vec3 T,out vec3 R,out bool hitg){T=vec3(1.);R=vec3(0.);hitg=false;float lw=0.,lg=0.;
 for(int i=0;i<STEPS;i++){float r=length(p.xz);vec2 s=S(r,p.y);float st;int k=0;
  if(m==0){st=s.x;if(st<.005)k=1;else if((r>5.25&&dot(p.xz,d.xz)>0.)||(p.y>22.7&&d.y>=0.)||(p.y<.0&&d.y<0.))break;}
  else if(m==1){st=min(-s.x,s.y);if(st<.005)k=-s.x<s.y?1:2;}
  else{float w=-s.y,pl=uLv+dot(p.xz,uSl),h=uWine<.5?-9.:abs(p.y-pl)>1.7?pl+sign(p.y-pl)*.7:H(p.xz,w),f=(m==2?h-p.y:p.y-h)*.72,o=-s.x;st=min(min(w,f),o);if(st<.005)k=f<=w&&f<=o?3:w<=o?2:4;
   if(look&&m==3&&uJet.w>0.){vec2 e=p.xz-vec2(uHit.x+(p.y-uLv)*uJet.x,uHit.y);float jr=uJet.w*(1.+max(p.y-uLv,0.)*.03),j=max(length(e)-jr,max(uJet.y-.3-p.y,p.y-uJet.z));if(j<.008){R+=T*jetc(normalize(uN*normalize(vec3(e.x,0.,e.y))),normalize(uN*d),jr,uJs);T=vec3(0.);hitg=true;return;}if(j<st){st=j;k=0;}}}
  if(k==0){p+=d*st;if(m==2)lw+=st;else if(m==1)lg+=st;continue;}
  if(k==4){if(d.y>0.){m=0;}p+=d*.03;continue;}
  if(k==1&&m==0&&s.y<.0){hitg=true;m=3;p+=d*.03;continue;}
  vec3 n=k==3?Hn(p,-s.y):Sn(p,k==1?0:1);float c=dot(n,d);bool fwd=k==1?(m==0?c<0.:c>0.):k==2?(m==1?c<0.:c>0.):(m==2?c>0.:c<0.);
  if(!fwd){float a=.012;p+=d*a;if(m==2)lw+=a;continue;}
  int q=k==1?1-m:k==3?5-m:m==1?(uWine>.5&&p.y<H(p.xz,-s.y)?2:3):1;hitg=true;
  if(k==2&&(m==3||q==3)&&uFilm>.01){float a=atan(p.z,p.x),b=tear(a,p.y),e=.016;float da=tear(a+e/4.4,p.y)-b,dy=tear(a,p.y+e)-b;float F=smoothstep(uFy+.4,uFy-.6,p.y);T*=exp(-uSig*(.05*F*uFilm+b*.10*uFilm));n=normalize(n+(normalize(vec3(-p.z,0.,p.x))*da+vec3(0,dy,0))/e*.035*uFilm);c=dot(n,d);}
  if(c>0.)n=-n;float n1=N1[m],n2=N1[q];vec3 t=refract(d,n,n1/n2);
  if(dot(t,t)<.5){d=reflect(d,n);p+=d*.012;continue;}
  float ci=n1>n2?dot(-n,t):dot(-n,d),r0=(n1-n2)/(n1+n2);r0*=r0;float F=r0+(1.-r0)*pow(1.-clamp(ci,0.,1.),5.);
  if(look)R+=T*exp(-uSig*lw)*F*lim(env(normalize(uN*reflect(d,n)),k==3?1.6:.6),k==3?3.:22.);
  T*=1.-F;d=t;m=q;p+=d*.012;}
 T*=exp(-uSig*lw-vec3(.030,.016,.022)*lg);if(look)R+=uAdd*(1.-exp(-lw*.4));}`;

/** How much red, green and blue light the wine swallows per cm. */
const WINE = [0.4, 2.6, 1.35] as const;

/** Glass + wine: every pixel follows its light ray through the real walls and the real liquid. */
export function createGlass(st: Stage) {
  const { sdf, outer: O } = createDistanceTexture(),
    G = st.G,
    low = st.low,
    U: Record<string, THREE.IUniform> = {
      uSdf: { value: sdf },
      uLv: { value: 10 },
      uSpin: { value: 0 },
      uTm: G.uT,
      uFilm: { value: 0 },
      uFy: { value: 14 },
      uWine: { value: 1 },
      uSl: { value: new THREE.Vector2() },
      uHit: { value: new THREE.Vector3() },
      uJet: { value: new THREE.Vector4() },
      uJs: { value: new THREE.Vector3(...WINE).multiplyScalar(2.4) },
      uSig: { value: new THREE.Vector3(...WINE) },
      uAdd: { value: new THREE.Vector3(0.03, 0.0016, 0.0026) },
      uN: { value: new THREE.Matrix3() },
      uInv: { value: new THREE.Matrix4() },
      uMod: { value: new THREE.Matrix4() },
      uTab: { value: new THREE.Vector4(-75, 75, -58, 70) },
      uTc: { value: new THREE.Color(0.1, 0.05, 0.03) },
      ...G,
    };
  const shell = (e: number, k: number) => {
    const P: THREE.Vector2[] = [],
      n = O.length - 1;
    O.forEach((v, i) => {
      if (i > 5 && i < n && i % k) return;
      const a = O[Math.max(i - 1, 0)],
        b = O[Math.min(i + 1, n)],
        N = new THREE.Vector2(b.y - a.y, a.x - b.x).normalize();
      P.push(new THREE.Vector2(i ? Math.max(v.x + N.x * e, 0) : 0, v.y + N.y * e));
    });
    P.push(new THREE.Vector2(O[n].x + e, BOWL.yt + e), new THREE.Vector2(0, BOWL.yt + e));
    return P;
  };
  const geo = new THREE.LatheGeometry(shell(0.03, 2), 72),
    m = new THREE.Mesh(
      new THREE.LatheGeometry(shell(0.11, 9), 36),
      new THREE.ShaderMaterial({
        defines: { STEPS: low ? 84 : 110 },
        uniforms: U,
        vertexShader: `varying vec3 vP,vW;void main(){vP=position;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
        fragmentShader: `varying vec3 vP,vW;uniform mat4 uInv,uMod;uniform sampler2D uB,uA;uniform mat4 uVP;uniform vec2 uRes,uJit;uniform vec4 uTab;uniform vec3 uTc;${ROOM}${TRACE}
  vec3 see(vec3 p,vec3 d){vec3 far,q;float t=d.y<-1e-3?-p.y/d.y:-1.;vec3 h=p+d*max(t,0.);if(t>=0.&&h.x>uTab.x&&h.x<uTab.y&&h.z>uTab.z&&h.z<uTab.w){q=h;far=uTc;}else{q=p+d*220.;far=bg(p,d);}
   vec4 c=uVP*vec4(q,1.);if(c.w<=0.)return far;vec2 u=c.xy/c.w*.5+.5,e=min(u,1.-u);return mix(far,textureLod(uB,u,0.).rgb,smoothstep(0.,.05,min(e.x,e.y)));}
  void main(){float z=length(vW-cameraPosition);if(z>texelFetch(uA,ivec2(gl_FragCoord.xy),0).a+.15)discard;
   vec3 o=(uInv*vec4(cameraPosition,1.)).xyz,d0=normalize(vP-o),d=normalize(d0+dFdx(d0)*uJit.x+dFdy(d0)*uJit.y),p=o+d*(length(vP-o)-.05),T,R;bool g;trace(p,d,0,true,T,R,g);
   gl_FragColor=g?vec4(min(R+T*see((uMod*vec4(p,1.)).xyz,normalize(uN*d)),vec3(30.)),-1.):texelFetch(uB,ivec2(gl_FragCoord.xy),0);}`,
      }),
    );
  const g = new THREE.Group();
  g.add(m);
  m.renderOrder = 2;
  st.front.add(g);
  st.glass = g.matrixWorld;
  /* a light stand-in, only for the reflection on the table */
  const gh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      ...GHOST,
      uniforms: U,
      vertexShader: `varying vec3 vP,vW,vN;void main(){vP=position;vN=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `varying vec3 vP,vW,vN;uniform float uLv,uWine;uniform vec3 uSig;${ROOM}void main(){vec3 v=normalize(cameraPosition-vW),n=normalize(vN);float f=pow(1.-abs(dot(n,v)),3.);float w=uWine*step(vP.y,uLv)*step(9.3,vP.y);vec3 c=mix(env(reflect(-v,n),2.)*.9,exp(-uSig*4.)*.45,w);gl_FragColor=vec4(c,mix(.08+.6*f,.93,w));}`,
    }),
  );
  gh.visible = false;
  st.scene.add(gh);
  st.mirror.push(gh);
  /* photons: the light that passes the glass and the wine lands on the table */
  const NP = low ? 210 : 300,
    cnt = NP * Math.round(NP * 1.7),
    RES = low ? 384 : 640,
    ct = () => new THREE.WebGLRenderTarget(RES, RES, { type: THREE.HalfFloatType, depthBuffer: false }),
    K1 = ct(),
    K2 = ct(),
    K3 = ct(),
    SL = 3;
  let sl = 0,
    ready = 0;
  G.uCau.value = K3.texture;
  const pg = new THREE.InstancedBufferGeometry(),
    pp = new Float32Array(cnt * 3);
  for (let a = 0, k = 0; a < SL; a++)
    for (let i = a; i < cnt; i += SL, k++) {
      pp[k * 3] = (((i % NP) + 0.5) / NP) * 2 - 1;
      pp[k * 3 + 1] = ((Math.floor(i / NP) + 0.5) / Math.round(NP * 1.7)) * 2 - 1;
    }
  pg.setAttribute("position", new THREE.BufferAttribute(pp, 3));
  pg.instanceCount = 2;
  const CU: Record<string, THREE.IUniform> = {
    ...U,
    uSig: { value: new THREE.Vector3(...WINE).multiplyScalar(0.4) },
    uL: { value: st.L },
    uC: { value: new THREE.Vector3() },
    uE: { value: new THREE.Vector3() },
    uAmp: { value: 1 },
    uRl: { value: new THREE.Matrix3() },
  };
  const pm = new THREE.Points(
    pg,
    new THREE.ShaderMaterial({
      defines: { STEPS: low ? 70 : 90 },
      uniforms: CU,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      vertexShader: `uniform vec3 uL,uC,uE;uniform vec4 uCauM;uniform mat4 uInv,uMod;uniform mat3 uRl;uniform float uAmp;varying vec3 vC;${ROOM}${TRACE}
  void main(){vec3 x=normalize(cross(vec3(0,1,0),uL)),y=cross(uL,x);vec3 o=uC+x*position.x*uE.x+y*position.y*uE.y+uL*9.;vec3 lp=(uInv*vec4(o,1.)).xyz,ld=normalize(uRl*(-uL)),T,R;bool g;vec3 p=lp,d=ld;
   float b=dot(lp.xz,ld.xz)/max(dot(ld.xz,ld.xz),1e-4);p+=ld*max(-b-5.6/max(length(ld.xz),.05),0.);gl_PointSize=3.;
   if(gl_InstanceID==1){g=false;for(int i=0;i<26;i++){float r=length(p.xz),s=S(r,p.y).x;if(s<.02){g=true;break;}if((r>5.25&&dot(p.xz,d.xz)>0.)||p.y<0.)break;p+=d*s;}}else trace(p,d,0,false,T,R,g);
   vec3 wp,wd;if(gl_InstanceID==1){wp=o;wd=-uL;vC=vec3(-uAmp);}else{wp=(uMod*vec4(p,1.)).xyz;wd=normalize(uN*d);vC=T*uAmp;}
   if(!g||wd.y>-.02){gl_Position=vec4(9.);return;}vec3 h=wp+wd*(max(wp.y,0.)/-wd.y);vec2 c=(h.xz-uCauM.xy)/uCauM.z;gl_Position=any(greaterThan(abs(c),vec2(1.)))?vec4(9.):vec4(c,0.,1.);}`,
      fragmentShader: `varying vec3 vC;void main(){vec2 q=gl_PointCoord*2.-1.;float w=max(1.-dot(q,q),0.);gl_FragColor=vec4(vC*w,1.);}`,
    }),
  );
  pm.frustumCulled = false;
  const ps = new THREE.Scene();
  ps.add(pm);
  const bl = full(
      { t: { value: null }, d: { value: new THREE.Vector2() }, a: { value: 0 } },
      `uniform sampler2D t;uniform vec2 d;uniform float a;varying vec2 u;void main(){vec3 s=vec3(0);float W=0.;for(int i=-4;i<=4;i++){float f=float(i),w=exp(-f*f/5.);s+=texture2D(t,u+d*f).rgb*w;W+=w;}gl_FragColor=vec4(s/W+(a>0.?1.:0.),a>0.?a:1.);}`,
      {
        transparent: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      },
    ),
    cc = new THREE.Color();
  const s = {
    group: g,
    uniforms: U,
    x: 0,
    z: 0,
    vx: 0,
    vz: 0,
    level: 11,
    spin: 0,
    hit: 0,
    hx: 0,
    hz: 0,
    film: 0,
    fy: 0,
    wine: true,
    kick(x: number, z: number) {
      s.vx += x;
      s.vz += z;
    },
    step(dt: number) {
      dt = Math.min(dt, 0.033);
      const w = 46,
        c = 1.9;
      for (let i = 0; i < 2; i++) {
        const h = dt / 2;
        s.vx += (-w * s.x - c * s.vx) * h;
        s.vz += (-w * s.z - c * s.vz) * h;
        s.x += s.vx * h;
        s.z += s.vz * h;
      }
      s.x = clamp(s.x, -0.7, 0.7);
      s.z = clamp(s.z, -0.7, 0.7);
      const reach = s.level + Math.hypot(s.x, s.z) * 4 + s.spin * 0.5;
      s.film = Math.max(s.film - dt * 0.1, clamp((reach - s.level - 0.5) * 0.8) * (s.wine ? 1 : 0));
      s.fy = Math.max(s.fy - dt * 0.16, Math.min(reach + 0.2, 18.5), s.level);
      U.uLv.value = s.level;
      U.uSl.value.set(s.x, s.z);
      U.uSpin.value = s.spin;
      U.uHit.value.set(s.hx, s.hz, s.hit);
      U.uFilm.value = s.film;
      U.uFy.value = s.fy;
      U.uWine.value = s.wine ? 1 : 0;
      g.updateMatrixWorld();
      U.uMod.value.copy(g.matrixWorld);
      U.uInv.value.copy(g.matrixWorld).invert();
      U.uN.value.setFromMatrix4(g.matrixWorld);
      CU.uRl.value.copy(U.uN.value).transpose();
      gh.matrixAutoUpdate = false;
      gh.matrix.copy(g.matrixWorld);
    },
  };
  const size = low ? 17 : 19;
  st.caustics = (r) => {
    const L = st.L,
      P = g.position,
      el = Math.hypot(L.x, L.z),
      k = 1 / L.y;
    CU.uC.value.set(P.x, P.y + 11.4, P.z);
    CU.uE.value.set(5.8, 11.6 * el + 5.2 * L.y, 0);
    G.uCauM.value.set(P.x - L.x * k * (P.y + 9.5), P.z - L.z * k * (P.y + 9.5), size, 0);
    const tx = (2 * size) / RES,
      dA = (4 * CU.uE.value.x * CU.uE.value.y) / cnt;
    CU.uAmp.value = (SL * dA * k) / (tx * tx) / (0.3927 * 9);
    const C0 = Math.ceil(cnt / SL);
    pg.setDrawRange(sl * C0, Math.min(C0, cnt - sl * C0));
    sl = (sl + 1) % SL;
    r.getClearColor(cc);
    const ca = r.getClearAlpha();
    r.setRenderTarget(K1);
    r.setClearColor(0, 0);
    r.clear();
    r.render(ps, ortho);
    r.setClearColor(cc, ca);
    const b = low ? 1.25 : 1;
    bl.uniforms.t.value = K1.texture;
    bl.uniforms.d.value.set(b / RES, 0);
    bl.uniforms.a.value = 0;
    pass(r, bl, K2);
    bl.uniforms.t.value = K2.texture;
    bl.uniforms.d.value.set(0, b / RES);
    bl.uniforms.a.value = ready++ < 2 ? 1 : 0.3;
    pass(r, bl, K3);
  };
  return s;
}

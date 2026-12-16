import * as THREE from "three";
import { keepDistance, type Stage } from "./stage";
import { loadTexture } from "./util";

const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+7.1;a*=.5;}return s;}`;

/** Table top in cm, seen from +z. */
const WIDTH = 210,
  BACK = -46,
  FRONT = 172,
  REPEAT = 46,
  SPOTS = 2;
const TINT = [0.95, 0.78, 0.62] as const,
  GLOSS = 0.42,
  ROUGH = 0.42,
  BUMP = 0.8;
/** Sunlight on the table: leaves drift across it, window bars stay put. */
const SUN_MASK = `(smoothstep(.0,.9,vn(w.xz*.085+vec2(uT*.05,uT*.03)))*.55+.6)*mix(.42,1.,smoothstep(.40,.62,fbm(w.xz*.055+vec2(sin(uT*.21)*.12,uT*.016)+3.)))*(1.-.62*smoothstep(1.6,.4,abs(dot(w.xz,vec2(.84,-.54))+17.)))*(1.-.62*smoothstep(1.6,.4,abs(dot(w.xz,vec2(.84,-.54))-15.)))`;

/** Wooden table with a soft reflection of everything that stands on it. */
export async function createTable(st: Stage) {
  const [d, n, q] = await Promise.all([
    loadTexture("wood-color", true),
    loadTexture("wood-normal"),
    loadTexture("wood-rough"),
  ]);
  [d, n, q].forEach((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 16;
  });
  /* contact shadow under each object: x, z, radius, strength */ const spots = Array.from(
    { length: SPOTS },
    () => new THREE.Vector4(0, 0, 1, 0),
  );
  const g = new THREE.PlaneGeometry(WIDTH, FRONT - BACK, 1, 1);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv,
    p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / REPEAT, p.getZ(i) / REPEAT);
  const m = keepDistance(
    new THREE.MeshStandardMaterial({
      map: d,
      normalMap: n,
      roughnessMap: q,
      color: new THREE.Color(...TINT),
      normalScale: new THREE.Vector2(BUMP, BUMP),
      roughness: 1,
    }),
    "table",
    (s) => {
      Object.assign(s.uniforms, {
        uMir: st.G.uMir,
        uMVP: st.G.uMVP,
        uCau: st.G.uCau,
        uCauM: st.G.uCauM,
        uT: st.G.uT,
        uGl: { value: GLOSS },
        uRo: { value: ROUGH },
        uBlob: { value: spots },
      });
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
        .replace("#include <fog_vertex>", "vWp=(modelMatrix*vec4(transformed,1.)).xyz;");
      s.fragmentShader = s.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
   uniform sampler2D uMir,uCau;uniform mat4 uMVP;uniform vec4 uCauM,uBlob[${SPOTS}];uniform float uT,uGl,uRo;varying vec3 vWp;${NOISE}
   vec3 sunMask(vec3 w){vec2 c=(w.xz-uCauM.xy)/uCauM.z*.5+.5;vec3 k=vec3(1.);vec2 e=min(c,1.-c);if(min(e.x,e.y)>0.){k=max(texture2D(uCau,c).rgb,0.);k=mix(vec3(1.),k,smoothstep(0.,.04,min(e.x,e.y)));}return k*vec3(${SUN_MASK});}
   float ao(vec3 w){float a=1.;for(int i=0;i<${SPOTS};i++){if(uBlob[i].w>0.){float d=length(w.xz-uBlob[i].xy)/uBlob[i].z;a*=1.-uBlob[i].w*exp(-max(d-.72,0.)*max(d-.72,0.)*7.);}}return a;}`,
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor=clamp(texture2D(roughnessMap,vRoughnessMapUv).g*uRo*2.,.05,1.);",
        )
        .replace(
          "#include <lights_fragment_begin>",
          THREE.ShaderChunk.lights_fragment_begin
            .replace(
              "getDirectionalLightInfo( directionalLight, directLight );",
              "getDirectionalLightInfo( directionalLight, directLight ); directLight.color*=sunMask(vWp);",
            )
            .replace(
              "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );",
              "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );reflectedLight.directSpecular=vec3(0.);/* a lamp shows in the mirror image, not twice */",
            ),
        )
        .replace(
          "#include <lights_fragment_maps>",
          `#include <lights_fragment_maps>
   {vec4 c=uMVP*vec4(vWp,1.);vec2 m=c.xy/c.w*.5+.5;vec2 nn=(texture2D(normalMap,vNormalMapUv).xy-.5)*.05;vec3 R=vec3(0);float lo=1.2+roughnessFactor*4.2;vec2 sp=vec2(.004,.012)*exp2(lo-2.);for(int i=0;i<5;i++)R+=textureLod(uMir,m+nn+vec2(0.,float(i-2))*sp,lo).rgb*(i==2?.3:.175);radiance=min(R,vec3(6.))*uGl*2.;}`,
        )
        .replace(
          "#include <aomap_fragment>",
          "{float a=ao(vWp);reflectedLight.indirectDiffuse*=a;reflectedLight.directDiffuse*=mix(1.,a,.35);reflectedLight.indirectSpecular*=mix(1.,a,.7);}",
        );
    },
  );
  const t = new THREE.Mesh(g, m);
  t.position.z = (BACK + FRONT) / 2;
  t.receiveShadow = true;
  const grp = new THREE.Group();
  grp.add(t);
  const lip = new THREE.Mesh(
    new THREE.BoxGeometry(WIDTH, 3, 1.2),
    keepDistance(
      new THREE.MeshStandardMaterial({ map: d, color: new THREE.Color(...TINT).multiplyScalar(0.8), roughness: 0.5 }),
    ),
  );
  lip.position.set(0, -1.52, BACK - 0.55);
  grp.add(lip);
  st.scene.add(grp);
  st.table = grp;
  return spots;
}

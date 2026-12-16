import * as THREE from "three";
import { BOWL } from "./glass";
import { ROOM, type Stage } from "./stage";
import { lerp } from "./util";

/** Wine falling from the bottle: a thin rope that speeds up and narrows. `sig`: light it swallows per cm. */
export function createStream(st: Stage, sig: THREE.Vector3) {
  const N = 60,
    R = 16,
    g = new THREE.BufferGeometry(),
    pos = new Float32Array((N + 1) * (R + 1) * 3),
    nor = new Float32Array((N + 1) * (R + 1) * 3),
    rad = new Float32Array((N + 1) * (R + 1)),
    ix: number[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j,
        c = a + R + 1;
      ix.push(a, a + 1, c, c, a + 1, c + 1);
    }
  g.setIndex(ix);
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("rad", new THREE.BufferAttribute(rad, 1));
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { uS: { value: sig }, uCl: { value: BOWL.yt }, ...st.G },
      vertexShader: `attribute float rad;varying vec3 vN,vW;varying float vR;void main(){vW=position;vN=normal;vR=rad;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform vec3 uS;uniform float uCl;varying vec3 vN,vW;varying float vR;${ROOM}void main(){if(vW.y<uCl)discard;/* below the rim the glass draws it */vec3 q=vW-cameraPosition;gl_FragColor=vec4(jetc(normalize(vN),normalize(q),vR,uS),length(q));}`,
    }),
  );
  m.frustumCulled = false;
  m.castShadow = true;
  st.scene.add(m);
  /** The part below the rim, which the glass shader draws: lean, surface height, top, radius. */
  const inGlass = new THREE.Vector4();
  /** From lip (x0,y0) at sideways speed vx down to y1; a..b is the visible part of the fall, 0..1. Returns where it lands. */
  const set = (x0: number, y0: number, vx: number, y1: number, a: number, b: number, t: number) => {
    m.visible = b > a + 0.01;
    inGlass.w = 0;
    if (!m.visible) return x0;
    const r0 = 0.42,
      h = y0 - y1,
      G = 981,
      v0 = 38,
      T = (-v0 + Math.sqrt(v0 * v0 + 2 * G * h)) / G;
    let k = 0,
      q = 0;
    for (let i = 0; i <= N; i++) {
      const u = lerp(a, b, i / N),
        s = u * T,
        y = y0 - v0 * s - (G * s * s) / 2,
        v = v0 + G * s,
        w = Math.sin(y * 1.1 + t * 21) * 0.04 * u + Math.sin(y * 0.43 + t * 13) * 0.05 * u,
        x = x0 + vx * s + w;
      let r = r0 * Math.pow(v0 / v, 0.42) * (1 + 0.12 * Math.sin(y * 1.7 + t * 30) * u);
      const tip = i / N;
      if (b < 0.995) r *= Math.min(1, (1 - tip) * 9 + 0.02);
      if (a > 0.005) r *= Math.min(1, tip * 9 + 0.02);
      if (b > 0.995) r *= 1 + 0.5 * Math.exp(-(1 - tip) * 26);
      for (let j = 0; j <= R; j++) {
        const th = (j / R) * (Math.PI * 2),
          c = Math.cos(th),
          n = Math.sin(th),
          sq = 1 + 0.22 * Math.sin(y * 0.8 + t * 8);
        pos[k] = x + r * c * sq;
        pos[k + 1] = y;
        pos[k + 2] = (r * n) / sq;
        nor[k] = c;
        nor[k + 1] = 0;
        nor[k + 2] = n;
        k += 3;
        rad[q++] = r;
      }
    }
    g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = g.attributes.rad.needsUpdate = true;
    const at = (u: number) => y0 - v0 * u * T - (G * u * u * T * T) / 2,
      ve = v0 + G * T;
    inGlass.set(-vx / ve, at(b), at(a), r0 * Math.pow(v0 / ve, 0.42));
    return x0 + vx * T;
  };
  return { set, inGlass };
}

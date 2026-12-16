import * as THREE from "three";
import { keepDistance } from "./stage";
import { loadTexture } from "./util";

/** Château du Pavillon, measured from its product photo: half width of the photo and radius from foot to mouth, as parts of the height. */
const PHOTO_HALF_WIDTH = 0.13010795454545454;
const OUTLINE = [
  0.044, 0.1023, 0.1156, 0.1185, 0.1199, 0.1202, 0.1202, 0.1205, 0.1205, 0.1205, 0.1205, 0.1205, 0.1205, 0.1205, 0.1205,
  0.1207, 0.121, 0.121, 0.121, 0.121, 0.121, 0.121, 0.1213, 0.1213, 0.1216, 0.1216, 0.1216, 0.1216, 0.1219, 0.1219,
  0.1222, 0.1224, 0.1224, 0.1224, 0.1224, 0.123, 0.123, 0.123, 0.1233, 0.1233, 0.1236, 0.1239, 0.1239, 0.1239, 0.1244,
  0.1244, 0.1244, 0.1247, 0.1247, 0.1253, 0.1253, 0.1256, 0.1256, 0.1261, 0.1261, 0.1267, 0.127, 0.1276, 0.1278, 0.1278,
  0.1276, 0.1267, 0.125, 0.1222, 0.1187, 0.1142, 0.1088, 0.1023, 0.0938, 0.0847, 0.0744, 0.0634, 0.0568, 0.0528, 0.0506,
  0.0494, 0.0486, 0.048, 0.048, 0.0477, 0.0474, 0.0474, 0.0474, 0.0472, 0.0469, 0.0466, 0.0463, 0.046, 0.046, 0.0457,
  0.0457, 0.0477, 0.0477, 0.0477, 0.0457, 0.0443, 0.031,
];
const HEIGHT = 30;

/** The store's bottle: photo outline turned into a solid, photo projected from the front, foil cut open. */
export async function createBottle() {
  const h = HEIGHT,
    n = OUTLINE.length - 1,
    cut = n - 5,
    pts = [new THREE.Vector2(0.001, 0)];
  const p = OUTLINE.map((v, i) => (i && i < n ? (OUTLINE[i - 1] + v * 2 + OUTLINE[i + 1]) / 4 : v));
  for (let i = 0; i <= cut; i++) pts.push(new THREE.Vector2(Math.max(0.001, p[i] * 0.982 * h), (i / n) * h));
  const g = new THREE.LatheGeometry(pts, 96),
    q = g.attributes.position,
    uv = g.attributes.uv;
  for (let i = 0; i < q.count; i++) uv.setXY(i, 0.5 + q.getX(i) / (2 * PHOTO_HALF_WIDTH * h), q.getY(i) / h);
  const tex = await loadTexture("chateau-du-pavillon", true);
  const mat = keepDistance(
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.5,
      metalness: 0,
      envMapIntensity: 1,
      color: new THREE.Color().setScalar(1.9),
    }),
    "bottle",
    (s) => {
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vOz;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvOz=normal.z;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vOz;float gL;")
        .replace(
          "#include <map_fragment>",
          "#include <map_fragment>\ndiffuseColor.rgb=mix(vec3(.010,.009,.007),diffuseColor.rgb,smoothstep(-.02,.07,vOz));{vec3 k=diffuseColor.rgb;/* studio-lit white wine: calm the lemon yellow down to straw */diffuseColor.rgb*=mix(vec3(1.),vec3(.50,.435,.30),smoothstep(.4,.58,k.g/max(k.r,.01))*smoothstep(.34,.12,k.b/max(k.r,.01))*smoothstep(.08,.3,k.r));}gL=smoothstep(.035,.16,dot(diffuseColor.rgb,vec3(.3,.6,.1)));",
        )
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(.09,.62,gL);");
    },
  );
  const grp = new THREE.Group(),
    body = new THREE.Mesh(g, mat);
  body.castShadow = body.receiveShadow = true;
  grp.add(body);
  const r = p[cut] * h * 0.9,
    y = (cut / n) * h,
    L = [
      [r * 1.12, y - 0.02],
      [r * 0.98, y + 0.1],
      [r * 0.96, y + 0.35],
      [r * 1.14, y + 0.5],
      [r * 1.16, y + 1.1],
      [r * 1.02, y + 1.3],
      [r * 0.74, y + 1.28],
      [r * 0.7, y - 1.5],
      [0.001, y - 1.5],
    ].map(([x, y]) => new THREE.Vector2(x, y));
  const lg = new THREE.LatheGeometry(new THREE.SplineCurve(L.slice(0, 6)).getPoints(30).concat(L.slice(6)), 64),
    lm = new THREE.Mesh(
      lg,
      keepDistance(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(0.018, 0.022, 0.012),
          roughness: 0.1,
          side: THREE.DoubleSide,
        }),
      ),
    );
  lm.castShadow = true;
  grp.add(lm);
  const lip = y + 1.25;
  grp.position.y = -lip;
  return { group: grp, lip };
}

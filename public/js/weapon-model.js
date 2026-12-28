// Carabina de pulso em primeira pessoa, montada com sólidos chanfrados. A câmera olha para -Z.
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from '../vendor/three-0.188.0.js';

const alloy = 0xd5d8ef, pearl = 0xfffaff, slate = 0x5a5b80, black = 0x161529, iron = 0x303149, light = -1;
export const MUZZLE_Z = -4.91;

function build() {
  const metal = { pos: [], col: [] }, glow = { pos: [], col: [] };
  const color = new Color();

  function solid(pts, faces, tint) {
    const target = tint === light ? glow : metal;
    color.set(tint === light ? 0xffffff : tint);
    const center = [0, 1, 2].map(k => pts.reduce((s, p) => s + p[k], 0) / pts.length);
    for (const face of faces) {
      const [a, b, c] = face.map(i => pts[i]);
      const u = b.map((v, k) => v - a[k]), v = c.map((q, k) => q - a[k]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const outward = n.reduce((s, q, k) => s + q * (a[k] - center[k]), 0) >= 0;
      for (let i = 1; i < face.length - 1; i++) {
        const tri = outward ? [face[0], face[i], face[i + 1]] : [face[0], face[i + 1], face[i]];
        for (const j of tri) { target.pos.push(...pts[j]); target.col.push(color.r, color.g, color.b); }
      }
    }
  }
  function prism(path, z1, z2, tint, x = 0, y = 0, scale = 1) {
    const n = path.length, idx = path.map((_, i) => i);
    const pts = [...path.map(([a, b]) => [a + x, b + y, z1]), ...path.map(([a, b]) => [a * scale + x, b * scale + y, z2])];
    solid(pts, [idx, idx.map(i => i + n), ...idx.map(i => [i, (i + 1) % n, (i + 1) % n + n, i + n])], tint);
  }
  function box(x, y, z, w, h, d, tint, k = 0) {
    const a = w / 2, b = h / 2;
    k = Math.min(k, a * .95, b * .95);
    prism(k
      ? [[a - k, b], [-a + k, b], [-a, b - k], [-a, -b + k], [-a + k, -b], [a - k, -b], [a, -b + k], [a, b - k]]
      : [[a, b], [-a, b], [-a, -b], [a, -b]], z - d / 2, z + d / 2, tint, x, y);
  }
  function ring(x, y, z, r, d, tint, n = 14, r2 = r) {
    prism(Array.from({ length: n }, (_, i) => [r * Math.cos((i + .5) * Math.PI * 2 / n), r * Math.sin((i + .5) * Math.PI * 2 / n)]),
      z - d / 2, z + d / 2, tint, x, y, r2 / r);
  }

  ring(0,0,-4.74,.176,.34,iron,10);
  ring(0,0,-4.52,.175,.075,light,10);
  ring(0,0,-4.35,.175,.25,black,10,.21);
  box(0,0,-4.02,.42,.47,.43,slate,.09);
  box(0,0,-3.78,.445,.51,.07,light,.08);
  box(0,0,-3.30,.48,.56,.88,iron,.09);
  for(const s of [-1,1]){
    box(s*.217,.027,-3.28,.134,.31,.85,alloy,.045);
    box(s*.294,.05,-3.26,.018,.126,.69,black);
    for(let j=0;j<4;j++)box(s*.303,.05,-3.53+j*.16,.018,.069,.105,light);
  }
  box(0,.271,-3.33,.241,.112,.87,black,.035);
  box(0,.331,-3.33,.055,.018,.74,light);
  box(0,0,-2.80,.57,.64,.20,black,.11);
  box(0,0,-2.62,.62,.66,.135,alloy,.115);
  box(0,0,-2.51,.565,.62,.09,light,.085);
  box(0,0,-2.03,.68,.74,.90,iron,.12);
  for(const s of [-1,1]){
    box(s*.307,.027,-2.11,.16,.48,.67,alloy,.047);
    box(s*.393,.074,-2.09,.024,.201,.46,black);
    box(s*.41,.11,-2.09,.016,.056,.37,light);
    box(s*.174,.332,-2.1,.13,.128,.72,pearl,.025);
  }
  box(0,.367,-2.13,.205,.062,.68,black);
  // Luminous open sight and twin rails.
  for(const s of [-1,1]){
    box(s*.155,.496,-2.28,.05,.25,.135,black,.014);
    box(s*.155,.576,-2.204,.024,.071,.018,light);
  }
  box(0,.625,-2.28,.351,.041,.134,iron,.014);
  box(0,.451,-2.33,.038,.075,.085,light);
  box(0,.387,-1.72,.38,.041,.19,black);
  for(let j=0;j<3;j++)box(0,.423,-1.776+j*.06,.215,.024,.029,light);
  for(let j=0;j<5;j++)box(0,.412,-2.35+j*.115,.174,.046,.071,j===0?light:slate,.011);
  box(0,0,-1.51,.706,.77,.23,black,.1);
  box(0,.01,-1.38,.72,.77,.058,light,.10);
  box(0,0,-1.11,.78,.83,.47,slate,.13);
  box(0,.38,-1.25,.461,.18,.33,black,.046);
  box(0,.474,-1.25,.30,.02,.16,light);
  box(0,0,-.7,.73,.74,.38,black,.11);

  const mesh = ({ pos, col }, material) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    g.computeVertexNormals();
    return new Mesh(g, material);
  };
  const lamp = new MeshBasicMaterial({ toneMapped: false });
  const group = new Group();
  group.add(mesh(metal, new MeshStandardMaterial({ vertexColors: true, metalness: .35, roughness: .42, flatShading: true })), mesh(glow, lamp));
  group.rotation.order = 'ZXY';
  return { group, lamp };
}

// O mesmo corpo com proporção e cor próprias para cada arma.
export const LOOKS = {
  pulse: { color: '#bdff24', scale: [1, 1, 1] },
  sniper: { color: '#38e8ff', scale: [.86, .88, 1.3] },
  bolt: { color: '#ff5cf0', scale: [1.1, 1.05, 1.1] },
  scatter: { color: '#ff9a2e', scale: [1.22, 1.12, .8] },
};
export const buildWeapon = build;

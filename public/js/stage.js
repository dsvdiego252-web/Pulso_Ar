// Cena 3D desenhada por cima da câmera: drones ao redor do jogador e a arma em primeira pessoa.
import {
  AmbientLight, DirectionalLight, GLTFLoader, Group, HemisphereLight, MeshBasicMaterial, PerspectiveCamera, PMREMGenerator,
  RoomEnvironment, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from '../vendor/three-0.188.0.js';
import { LOOKS } from './arsenal.js';
import { clamp } from './dom.js';

const LONG_FOV = 58, DRONE_SCALE = .21;
export const DRONE_WIDTH = 5.3 * DRONE_SCALE; // metros virtuais, ponta a ponta

const v = new Vector3();
let halfTan = Math.tan(LONG_FOV * Math.PI / 360); // tangente de meio campo de visão vertical
let renderer, world, eye, hands, handsEye, gun, model, alertLamp, w = 1, h = 1, weaponKey = 'spark', wanted;
const guns = new Map(); // arma → { model, tip } já carregados

async function create() {
  renderer = new WebGLRenderer({ canvas: document.getElementById('stage'), alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.autoClear = false;
  world = new Scene(); hands = new Scene();
  const pmrem = new PMREMGenerator(renderer), env = pmrem.fromScene(new RoomEnvironment(), .04).texture;
  pmrem.dispose();
  for (const s of [world, hands]) {
    s.environment = env; s.environmentIntensity = .55;
    const key = new DirectionalLight(0xffffff, 2.2), rim = new DirectionalLight(0xa36bff, 2.4);
    key.position.set(-2, 4, 3); rim.position.set(4, 1.5, -2);
    s.add(new HemisphereLight(0xffffff, 0x3d2a70, .9), key, rim);
  }
  eye = new PerspectiveCamera(LONG_FOV, 1, .05, 60);
  eye.rotation.order = 'YXZ';
  handsEye = new PerspectiveCamera(60, 1, .1, 20);
  gun = new Group();
  gun.rotation.order = 'ZXY';
  hands.add(gun, new AmbientLight(0xffffff, .3));
  alertLamp = new MeshBasicMaterial({ color: '#ff2246', toneMapped: false });
  model = (await new GLTFLoader().loadAsync('models/drone.glb')).scene;
  model.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name.startsWith('Verde')) {
      o.userData.lamp = true;
      o.material = new MeshBasicMaterial({ color: m.name.includes('.') ? '#a6f21a' : '#bdff24', toneMapped: false });
    } else m.metalness = Math.min(m.metalness, .45);
  });
  // Compila os materiais agora, para o primeiro quadro da partida não engasgar.
  world.add(model);
  renderer.compile(world, eye);
  world.remove(model);
}
let loading;
export const loadStage = () => loading ??= create().catch(e => { loading = null; throw e; });

const BACK = -1.15, TIP = new Vector3(0, 0, -2.6); // distância da coronha até os olhos
const fetching = new Map();
export function loadWeapon(key) {
  if (!fetching.has(key)) fetching.set(key, fetchWeapon(key).catch(e => { fetching.delete(key); throw e; }));
  return fetching.get(key);
}
async function fetchWeapon(key) {
  const [{ scene }] = await Promise.all([new GLTFLoader().loadAsync(`models/weapons/${key}.glb`), loadStage()]);
  const { color, size, back, muzzle: [x, y] } = LOOKS[key];
  scene.traverse(o => {
    if (!o.isMesh) return;
    if (o.material.name.endsWith('energia')) o.material = new MeshBasicMaterial({ color, toneMapped: false });
    else o.material.metalness = Math.min(o.material.metalness, .5); // sem cenário para refletir, metal puro fica preto
  });
  const body = new Group();
  body.add(scene);
  body.rotation.y = Math.PI / 2; // a frente do modelo é +X; a da câmera, -Z
  body.scale.setScalar(size);
  body.position.z = BACK + back * size;
  const holder = new Group();
  holder.add(body);
  guns.set(key, { model: holder, tip: new Vector3(0, y * size, body.position.z - x * size) });
  gun.add(holder); renderer.compile(hands, handsEye); gun.remove(holder); // compila sem trocar a arma da mão
}

export function resizeStage(width, height) {
  w = width; h = height;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.setSize(w, h, false);
  eye.aspect = handsEye.aspect = w / h;
  // O campo de visão da câmera é maior no lado comprido da tela, em pé ou deitado.
  halfTan = Math.tan(LONG_FOV * Math.PI / 360) * Math.min(1, h / w);
  eye.fov = Math.atan(halfTan) * 360 / Math.PI;
  handsEye.fov = 2 * Math.atan(h / 2 / (w > h ? h * .8 : Math.min(w, h * .56))) * 180 / Math.PI;
  eye.updateProjectionMatrix(); handsEye.updateProjectionMatrix();
}

export const halfWidthAngle = () => Math.atan(halfTan * w / h);
export const halfHeightAngle = () => Math.atan(halfTan);

export function look(yaw, pitch, zoom) {
  eye.rotation.set(pitch, -yaw, 0);
  if (eye.zoom !== zoom) { eye.zoom = zoom; eye.updateProjectionMatrix(); }
  eye.updateMatrixWorld();
}

/** Ponto do mundo → tela. unit: quantos pixels ocupa 1 metro naquela distância. */
export function project(x, y, z) {
  v.set(x, y, z).applyMatrix4(eye.matrixWorldInverse);
  const depth = -v.z, unit = h / 2 / halfTan * eye.zoom / Math.max(.05, Math.abs(depth));
  return { x: w / 2 + v.x * unit, y: h / 2 - v.y * unit, unit, behind: depth <= .05 };
}

export function addDrone() {
  const root = model.clone();
  root.scale.setScalar(.001);
  const lamps = [];
  root.traverse(o => { if (o.userData.lamp) lamps.push([o, o.material]); });
  const wings = [root.getObjectByName('wingL'), root.getObjectByName('wingR')];
  world.add(root);
  return {
    pose(d) {
      root.position.set(d.x, d.y, d.z);
      root.lookAt(0, 0, 0);
      root.rotateY(d.yaw); root.rotateX(d.pitch); root.rotateZ(d.bank);
      root.scale.setScalar(DRONE_SCALE * d.grow);
      const flap = .1 * Math.sin(d.life * 5 + d.phase);
      wings[0].rotation.z = -flap; wings[1].rotation.z = flap;
      for (const [mesh, normal] of lamps) mesh.material = d.charge ? alertLamp : normal;
    },
    remove() { world.remove(root); },
  };
}

export function setWeapon(key) {
  wanted = key;
  if (guns.has(key)) { weaponKey = key; gun.clear(); gun.add(guns.get(key).model); return; }
  // Ainda baixando: segue com a arma anterior na mão até chegar.
  loadWeapon(key).then(() => { if (wanted === key) setWeapon(key); }, e => console.warn('Arma:', e.message));
}
export const colorOf = key => LOOKS[key].color;
export const weaponColor = () => LOOKS[weaponKey].color;

/** Desenha tudo e devolve onde está a ponta do cano na tela. */
export function drawStage({ time, kick, zoom, sway, lower = 0 }) {
  const g = gun, hide = clamp(zoom, 0, 1);
  const tall = Math.tan(handsEye.fov * Math.PI / 360); // a arma acompanha a altura visível, em pé ou deitado
  g.rotation.set(.05 + kick * .066 - lower * .5, .1 * (1 - hide) - sway * .095, -.06 * (1 - hide));
  g.position.set((.42 + Math.sin(time * 1.9) * .012) * (1 - hide),
    -.36 - .93 * tall + Math.sin(time * 3.1) * .014 - kick * .04 - .3 * hide - lower * 1.2, kick * .1);
  g.updateMatrixWorld();
  renderer.clear();
  renderer.render(world, eye);
  renderer.clearDepth();
  renderer.render(hands, handsEye);
  v.copy(guns.get(weaponKey)?.tip ?? TIP).applyMatrix4(g.matrixWorld).project(handsEye);
  return [(v.x + 1) * w / 2, (1 - v.y) * h / 2];
}

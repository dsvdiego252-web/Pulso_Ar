// Cena 3D desenhada por cima da câmera: drones ao redor do jogador e a arma em primeira pessoa.
import {
  AmbientLight, DirectionalLight, GLTFLoader, HemisphereLight, MeshBasicMaterial, PerspectiveCamera, PMREMGenerator,
  RoomEnvironment, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from '../vendor/three-0.188.0.js';
import { buildWeapon, LOOKS, MUZZLE_Z } from './weapon-model.js';
import { clamp } from './dom.js';

const LONG_FOV = 58, DRONE_SCALE = .21;
export const DRONE_WIDTH = 5.3 * DRONE_SCALE; // metros virtuais, ponta a ponta

const v = new Vector3();
let halfTan = Math.tan(LONG_FOV * Math.PI / 360); // tangente de meio campo de visão vertical
let renderer, world, eye, hands, handsEye, gun, model, alertLamp, w = 1, h = 1, weaponKey = 'pulse';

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
  gun = buildWeapon();
  hands.add(gun.group, new AmbientLight(0xffffff, .3));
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
  renderer.compile(world, eye); renderer.compile(hands, handsEye);
  world.remove(model);
}
let loading;
export const loadStage = () => loading ??= create().catch(e => { loading = null; throw e; });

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
  weaponKey = LOOKS[key] ? key : 'pulse';
  gun.lamp.color.set(LOOKS[weaponKey].color);
}
export const weaponColor = () => LOOKS[weaponKey].color;

/** Desenha tudo e devolve onde está a ponta do cano na tela. */
export function drawStage({ time, kick, zoom, sway, lower = 0 }) {
  const g = gun.group, hide = clamp(zoom, 0, 1), scale = LOOKS[weaponKey].scale;
  g.rotation.set(.08 + kick * .066 - lower * .5, .046 * (1 - hide) - sway * .095, -.095 * (1 - hide));
  g.position.set((.655 + Math.sin(time * 1.9) * .017) * (1 - hide),
    -2.0 + Math.sin(time * 3.1) * .021 - kick * .06 - .065 * hide - lower * 1.2, kick * .12);
  g.scale.set(...scale);
  g.updateMatrixWorld();
  renderer.clear();
  renderer.render(world, eye);
  renderer.clearDepth();
  renderer.render(hands, handsEye);
  v.set(0, 0, MUZZLE_Z).applyMatrix4(g.matrixWorld).project(handsEye);
  return [(v.x + 1) * w / 2, (1 - v.y) * h / 2];
}

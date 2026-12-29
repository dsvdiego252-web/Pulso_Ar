// Câmera traseira, sensor de movimento e tela sempre ligada.
import { clamp } from './dom.js';

const video = document.querySelector('video');
const rad = Math.PI / 180;
let stream = null, token = 0, wake = null, pose = null, origin = null, angles = null, listening = false;

export const camera = {
  video,
  get on() { return !!stream; },
  get lost() { return !!stream && (video.paused || stream.getVideoTracks()[0]?.readyState !== 'live'); },
};

/** Abre a câmera. Devolve false se outra chamada (ou closeCamera) passou na frente. */
export async function openCamera(onEnded) {
  closeCamera();
  const key = token;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem câmera');
  const s = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
  });
  if (key !== token) { s.getTracks().forEach(t => t.stop()); return false; }
  stream = s;
  video.srcObject = s;
  await video.play();
  if (key !== token) return false;
  s.getVideoTracks()[0].onended = () => { if (key === token) onEnded?.(); };
  keepAwake();
  return true;
}

export function closeCamera() {
  token++;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  video.srcObject = null;
  video.style.transform = '';
  wake?.release().catch(() => {});
  wake = null;
}

export async function keepAwake() {
  try { wake = await navigator.wakeLock?.request('screen') ?? null; } catch { /* sem suporte */ }
}

// Direção para onde a câmera traseira aponta, a partir dos ângulos do aparelho.
function sensor(e) {
  if (e.alpha == null || e.beta == null || e.gamma == null) return;
  const a = e.alpha * rad, b = e.beta * rad, g = e.gamma * rad;
  angles = { a, b, g };
  const x = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
  const y = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  pose = { yaw: Math.atan2(x, y), pitch: Math.asin(clamp(-Math.cos(b) * Math.cos(g), -1, 1)) };
  origin ??= pose;
}

/** Pede o sensor. Chame dentro de um toque: o iPhone só mostra a permissão assim. */
export async function startMotion() {
  if (!window.DeviceOrientationEvent) return false;
  let answer = 'granted';
  try { answer = await (DeviceOrientationEvent.requestPermission?.() ?? 'granted'); } catch { answer = 'denied'; }
  if (answer !== 'granted') return false;
  if (!listening) { addEventListener('deviceorientation', sensor); listening = true; }
  return true;
}
/** Espera a primeira leitura. Aparelhos sem giroscópio nunca enviam nenhuma. */
export async function hasMotion() {
  for (let i = 0; i < 20 && !pose; i++) await new Promise(r => setTimeout(r, 50));
  return !!pose;
}
export function stopMotion() { removeEventListener('deviceorientation', sensor); listening = false; pose = origin = angles = null; }
/** Ângulos do aparelho e giro da tela, em radianos; null sem sensor. */
export const attitude = () => angles && { ...angles, screen: (screen.orientation?.angle ?? window.orientation ?? 0) * rad };
export function centerMotion() { origin = pose; }

/** Giro desde o centro: yaw positivo para a direita, pitch positivo para cima. */
export function motion() {
  if (!pose || !origin) return null;
  const d = pose.yaw - origin.yaw;
  return { yaw: Math.atan2(Math.sin(d), Math.cos(d)), pitch: pose.pitch - origin.pitch };
}

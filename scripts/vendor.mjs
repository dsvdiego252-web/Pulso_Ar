// Gera public/vendor a partir do node_modules. Só é preciso rodar ao atualizar uma biblioteca:
//   npm install && npm run vendor
// O nome dos arquivos leva a versão porque /vendor é servido com cache permanente.
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const out = 'public/vendor';
const version = async name => JSON.parse(await readFile(`node_modules/${name}/package.json`, 'utf8')).version;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const bundle = (contents, name) => build({
  stdin: { contents, resolveDir: '.' }, bundle: true, minify: true, format: 'esm',
  target: 'es2022', outfile: `${out}/${name}`, legalComments: 'eof',
});

await bundle(`
  export {
    AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh,
    MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, Scene, SRGBColorSpace,
    ACESFilmicToneMapping, Vector3, WebGLRenderer,
  } from 'three';
  export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
  export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
`, `three-${await version('three')}.js`);
await bundle(`export { Peer } from 'peerjs';`, `peerjs-${await version('peerjs')}.js`);
await bundle(`import qr from 'qrcode-generator'; export default qr;`, `qrcode-${await version('qrcode-generator')}.js`);

const mp = 'node_modules/@mediapipe/tasks-vision';
const dir = `${out}/mediapipe-${await version('@mediapipe/tasks-vision')}`;
await mkdir(dir, { recursive: true });
for (const [from, to] of [
  ['vision_bundle.mjs', 'vision_bundle.js'], ['LICENSE', 'LICENSE'],
  ['wasm/vision_wasm_module_internal.js', 'vision_wasm_module_internal.js'],
  ['wasm/vision_wasm_module_internal.wasm', 'vision_wasm_module_internal.wasm'],
]) await cp(`${mp}/${from}`, `${dir}/${to}`);
const file = `${dir}/vision_bundle.js`;
await writeFile(file, (await readFile(file, 'utf8')).replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n'));

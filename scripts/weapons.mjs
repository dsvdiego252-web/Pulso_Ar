// Prepara as armas para o celular: node scripts/weapons.mjs <pasta com os GLB do Pulso-Arsenal>
// Tira o que o jogo não usa, simplifica sem mudar a silhueta e compacta os números.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { mkdir, readdir, stat } from 'node:fs/promises';

const NAMES = { faisca: 'spark', ion: 'ion', vortice: 'vortex', prisma: 'prism', eclipse: 'eclipse', supernova: 'nova' };
const from = process.argv[2], to = 'public/models/weapons';
await mkdir(to, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const file of (await readdir(from)).filter(f => f.endsWith('.glb')).sort()) {
  const key = NAMES[file.replace(/^\d+-|\.glb$/g, '').toLowerCase()];
  if (!key) continue;
  const doc = await io.read(`${from}/${file}`), root = doc.getRoot();
  for (const ext of root.listExtensionsUsed()) if (/clearcoat|emissive/.test(ext.extensionName)) ext.dispose();
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) p.setAttribute('TEXCOORD_0', null);
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: .5, error: .0012 }), dedup(), prune(), quantize({ quantizePosition: 14, quantizeNormal: 8 }));
  await io.write(`${to}/${key}.glb`, doc);
  const tris = root.listMeshes().flatMap(m => m.listPrimitives()).reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
  console.log(key, Math.round((await stat(`${from}/${file}`)).size / 1024), '→', Math.round((await stat(`${to}/${key}.glb`)).size / 1024), 'KB,', tris, 'triângulos');
}

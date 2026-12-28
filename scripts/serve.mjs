// Servidor local sem dependências, com os mesmos cabeçalhos do vercel.json.
// Com BASE=/Pulso_Ar imita o GitHub Pages: jogo em subpasta e sem cabeçalhos.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public', import.meta.url));
const { headers } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp',
  '.png': 'image/png', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary',
  '.webmanifest': 'application/manifest+json',
};
const base = process.env.BASE ?? '';
const port = Number(process.env.PORT) || 5173;
// Só no servidor local: libera os servidores locais usados nos testes.
const local = [process.env.SINAL, process.env.RELE].filter(Boolean).map(h => ` http://${h} ws://${h}`).join('');

createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!path.startsWith(base + '/')) { res.statusCode = 404; res.end('404'); return; }
  path = path.slice(base.length);
  if (path.endsWith('/')) path += 'index.html';
  for (const { key, value } of base ? [] : headers[0].headers) {
    res.setHeader(key, key === 'Content-Security-Policy' ? value.replace('wss://0.peerjs.com', `$&${local}`) : value);
  }
  try {
    let body = await readFile(join(root, path));
    if (local && path.endsWith('.html')) body = String(body).replace('wss://0.peerjs.com', `$&${local}`);
    res.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end('404');
  }
}).listen(port, () => console.log(`Pulso AR em http://localhost:${port}`));

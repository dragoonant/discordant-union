// Battlefield figures, stage 3: a small local server for turning the models into sprite sheets.
// It serves the render page (sprite-page.html), three.js from a sibling project's install, and the
// models; the page draws each model from the game's eight facings and posts the sheets back here,
// which writes them to public/assets/figures/. Open http://127.0.0.1:5212/ in a browser to run it.
//   node tools/audition/sprite-server.mjs [path to a node_modules/three folder]
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const THREE = resolve(process.argv[2] ?? '../Civic Type R Racer/node_modules/three');
const GLB = resolve('audition/figures/glb');
const OUT = resolve('public/assets/figures');
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary', '.json': 'application/json' };
if (!existsSync(join(THREE, 'build/three.module.js'))) throw new Error(`no three.js at ${THREE}`);
mkdirSync(OUT, { recursive: true });

const under = (root, rel) => {
  const p = normalize(join(root, rel));
  return p.startsWith(root) ? p : null;
};

createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/save') {
    const name = (url.searchParams.get('name') ?? '').replace(/[^a-z0-9-]/g, '');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      writeFileSync(join(OUT, `${name}.png`), Buffer.concat(chunks));
      console.log(`saved ${name}.png`);
      res.writeHead(200).end('ok');
    });
    return;
  }
  let file = null;
  if (url.pathname === '/') file = resolve('tools/audition/sprite-page.html');
  else if (url.pathname === '/models.json') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(readdirSync(GLB).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))));
  } else if (url.pathname.startsWith('/three/')) file = under(THREE, url.pathname.slice(7));
  else if (url.pathname.startsWith('/glb/')) file = under(GLB, url.pathname.slice(5));
  if (!file || !existsSync(file)) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(file));
}).listen(5212, '127.0.0.1', () => console.log('sprite server on http://127.0.0.1:5212/'));

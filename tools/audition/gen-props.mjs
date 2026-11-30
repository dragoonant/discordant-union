// Battlefield props (trees, bushes, rocks, crates, sandbags) as cut-out sprites, plus warmer wall and
// roof surfaces, through the local Flux Studio. Each prop is rendered alone on white from the
// battlefield's own angle, then cut out by flood-filling the white in from the border, so pale parts
// inside the prop survive. Review audition/props/sheet.jpg and re-run with --publish id=take to choose.
//   node tools/audition/gen-props.mjs [--only id] [--seed 9600]
//   node tools/audition/gen-props.mjs --publish pine=1 pine2=3 ...
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const RAW = 'audition/props';
const FLUX = 'http://127.0.0.1:7880';
const VIEW =
  'seen from a high three-quarter angle about thirty degrees above the horizon, photorealistic, physically based materials, soft overcast daylight from the upper left, ' +
  'the whole object inside the frame with clear space all round, isolated on a plain pure white background, no ground, no cast shadow, wordless and untitled';

export const PROPS = {
  pine: `one tall mature mountain spruce tree with dense drooping dark green branches and a short bare trunk, ${VIEW}`,
  pine2: `one slim young mountain pine tree, sparse uneven dark green branches, some dead twigs, a thin bare trunk, ${VIEW}`,
  bush: `one low wild juniper bush, dense rounded dark green foliage with a few brown twigs, wider than tall, ${VIEW}`,
  rock: `one weathered grey granite boulder with moss on top, broad and low, irregular and fractured, ${VIEW}`,
  crate: `one old wooden military supply crate with rope handles and metal corner straps, a plain cube of weathered unpainted planks turned so one vertical edge points at the camera and two sides show equally, ${VIEW}`,
  sandbag: `one low square emplacement of stacked dusty tan sandbags three layers high, turned so one corner points at the camera, ${VIEW}`,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, body) => {
  const r = await fetch(FLUX + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
};

const args = process.argv.slice(2);
const opt = (name, dflt) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : dflt);

if (args[0] === '--publish') {
  execFileSync('python', ['tools/audition/cut-props.py', ...args.slice(1)], { stdio: 'inherit' });
} else {
  mkdirSync(RAW, { recursive: true });
  const status = await api('/api/status');
  if (status.running || status.queued) throw new Error('Flux Studio is busy with another job; not queueing behind it.');
  const hy = await (await fetch('http://127.0.0.1:7860/api/local')).json();
  if (hy.busy) throw new Error('Hunyuan Studio is using the GPU; one GPU job at a time.');
  await api('/api/settings', { freeAfter: false });
  try {
    for (const [i, [id, prompt]] of Object.entries(PROPS).entries()) {
      if (opt('only', id) !== id) continue;
      if ([1, 2, 3].every((k) => existsSync(`${RAW}/${id}-${k}.png`))) continue;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const { id: job } = await api('/api/jobs', { model: 'klein', prompt, aspect: id.startsWith('pine') ? '2:3' : '1:1', megapixels: 1, batch: 3, seed: Number(opt('seed', 9600)) + i });
        let j;
        do {
          await sleep(1500);
          j = await api(`/api/jobs/${job}`);
        } while (!['done', 'failed', 'cancelled'].includes(j.status));
        if (j.status !== 'done') {
          console.log(`${id}: ${j.status}, attempt ${attempt}`);
          continue;
        }
        for (const [k, image] of j.images.entries()) writeFileSync(`${RAW}/${id}-${k + 1}.png`, Buffer.from(await (await fetch(`${FLUX}/files/${job}/${image}`)).arrayBuffer()));
        console.log(`${id}: 3 takes`);
        break;
      }
    }
  } finally {
    await api('/api/settings', { freeAfter: true }).catch(() => {});
  }
}

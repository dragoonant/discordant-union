// Battlefield figures, stage 2: picked concept images to textured models through the local Hunyuan Studio
// (port 7860), one at a time. Idempotent: a model already on disk is skipped.
//   node tools/audition/figures-3d.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SRC = 'audition/figures';
const OUT = 'audition/figures/glb';
const HUNYUAN = 'http://127.0.0.1:7860';

/** Which concept take each model is built from (picked by eye on the review sheets, 2026-11-29). */
export const PICKS = {
  'merc-stand': 1, 'merc-crouch': 4, 'merc-prone': 1,
  'enemy-stand': 1, 'enemy-crouch': 2, 'enemy-prone': 1,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, body) => {
  const r = await fetch(HUNYUAN + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
};

mkdirSync(OUT, { recursive: true });
for (const [name, take] of Object.entries(PICKS)) {
  const out = `${OUT}/${name}.glb`;
  if (existsSync(out)) continue;
  const t0 = Date.now();
  const image = readFileSync(`${SRC}/${name}-${take}.png`).toString('base64');
  // job ids are kept on disk, so a run that is cut short picks its job up again instead of starting another
  const ids = existsSync(`${OUT}/jobs.json`) ? JSON.parse(readFileSync(`${OUT}/jobs.json`, 'utf8')) : {};
  let id = ids[name];
  if (id && !(await fetch(`${HUNYUAN}/api/jobs/${id}`)).ok) id = null;
  if (!id) {
    ({ id } = await api('/api/jobs', { mode: 'image', name, image, params: { octree: 384, steps: 50, faceCount: 40000, texture: true, texRes: 1024, removeBg: true, cutBase: false, seed: 1234 } }));
    writeFileSync(`${OUT}/jobs.json`, JSON.stringify({ ...ids, [name]: id }));
  }
  let job;
  for (;;) {
    await sleep(4000);
    job = await api(`/api/jobs/${id}`);
    if (['completed', 'failed', 'cancelled'].includes(job.status)) break;
  }
  if (job.status !== 'completed') {
    console.log(`FAILED ${name}: ${job.status} ${job.error ?? ''} ${(job.log ?? []).slice(-3).join(' | ')}`);
    continue;
  }
  const r = await fetch(`${HUNYUAN}/api/jobs/${id}/files/textured.glb`);
  if (!r.ok) {
    console.log(`FAILED ${name}: no textured.glb (HTTP ${r.status}); files: ${job.files}`);
    continue;
  }
  writeFileSync(out, Buffer.from(await r.arrayBuffer()));
  console.log(`${name}: model in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
console.log('done');

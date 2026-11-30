// Renders the art audition through the local Flux Studio (port 7880), one job at a time.
// Idempotent: a render that is already on disk is skipped. Usage:
//   node tools/audition/gen-images.mjs [--only <style or subject id>] [--batch 2] [--seed 1000]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { STYLES, SUBJECTS, promptFor } from './styles.mjs';

const FLUX = 'http://127.0.0.1:7880';
const OUT = 'audition/img';
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? dflt : process.argv[i + 1];
};
const only = arg('only', '');
const batch = Number(arg('batch', 2));
const seed0 = Number(arg('seed', 1000));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, body) => {
  const r = await fetch(FLUX + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
};

mkdirSync(OUT, { recursive: true });
const status = await api('/api/status');
if (status.running || status.queued) throw new Error('Flux Studio is busy with another job; not queueing behind it.');
await api('/api/settings', { freeAfter: false });

let n = 0;
try {
  for (const [si, style] of STYLES.entries()) {
    for (const [ji, subject] of SUBJECTS.entries()) {
      if (only && !style.id.includes(only) && subject.id !== only) continue;
      const names = Array.from({ length: batch }, (_, k) => `${OUT}/${style.id}-${subject.id}-${k + 1}.jpg`);
      if (names.every(existsSync)) continue;
      const t0 = Date.now();
      const { id } = await api('/api/jobs', {
        model: 'klein', prompt: promptFor(style, subject), aspect: subject.aspect, megapixels: 1, batch, seed: seed0 + si * 10 + ji,
      });
      let job;
      for (;;) {
        await sleep(1500);
        job = await api(`/api/jobs/${id}`);
        if (['done', 'failed', 'cancelled'].includes(job.status)) break;
      }
      if (job.status !== 'done') {
        console.log(`FAILED ${style.id} ${subject.id}: ${job.error ?? job.status}`);
        continue;
      }
      for (const [k, image] of job.images.entries()) {
        const png = `${names[k]}.png`;
        writeFileSync(png, Buffer.from(await (await fetch(`${FLUX}/files/${id}/${image}`)).arrayBuffer()));
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '3', names[k]]);
        unlinkSync(png);
      }
      n += job.images.length;
      console.log(`${style.id} ${subject.id}: ${job.images.length} images in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
  }
} finally {
  await api('/api/settings', { freeAfter: true }).catch(() => {});
}
console.log(`done: ${n} new images`);

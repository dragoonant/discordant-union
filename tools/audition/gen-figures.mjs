// Battlefield figures, stage 1: concept images through the local Flux Studio.
// A standing figure is rendered first; the kneeling and prone poses are image edits of the picked
// standing take, so all three are the same soldier in the same kit. Stage 2 (figures-3d.mjs) turns
// the picked images into models.
//   node tools/audition/gen-figures.mjs stand            four standing takes per figure
//   node tools/audition/gen-figures.mjs poses merc=2 enemy=1    poses from the picked standing take
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';

const OUT = 'audition/figures';
const FLUX = 'http://127.0.0.1:7880';
// Realistic adult proportions, about seven and a half head-heights; plain measurements and materials only.
const STYLE =
  'full body from boots to head, the whole figure inside the frame with clear space all round, seen from the front and slightly to one side at eye level, ' +
  'realistic adult proportions about seven and a half head-heights tall, a photorealistic game character model with physically based cloth and metal, matte finish, ' +
  'soft even studio light with no cast shadow, isolated on a plain pure white background, no base, no ground, plain unmarked clothing with no badges or writing, wordless and untitled';

export const FIGURES = {
  merc: 'a mercenary rifleman in mismatched field gear: faded olive jacket, khaki trousers, an olive flak vest with pouches, brown boots, a dark green cloth cap, fingerless gloves',
  enemy: 'a soldier of a private army: plain grey uniform jacket and trousers, black boots, a black webbing belt with pouches, a dark red beret',
};
const STAND = 'standing upright with feet apart, holding an assault rifle in both hands across the chest, muzzle angled down, looking ahead';
const POSES = {
  crouch: 'Same soldier, same clothes, same rifle: now kneeling on the right knee with the left foot forward, rifle raised to the shoulder and aimed straight ahead. Whole figure in frame, plain pure white background, no cast shadow.',
  prone: 'Same soldier, same clothes, same rifle: now lying flat on the stomach on the ground, legs stretched out behind, propped on both elbows with the rifle aimed straight ahead, seen from the front and slightly above so the whole length of the body shows. Whole figure in frame, plain pure white background, no cast shadow.',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, body) => {
  const r = await fetch(FLUX + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
};
async function render(body, stem) {
  // the studio now and then fails a job on a locked output file; the same job goes through on a second try
  let job;
  let id;
  for (let attempt = 1; ; attempt++) {
    ({ id } = await api('/api/jobs', body));
    for (;;) {
      await sleep(1500);
      job = await api(`/api/jobs/${id}`);
      if (['done', 'failed', 'cancelled'].includes(job.status)) break;
    }
    if (job.status === 'done') break;
    if (attempt === 3) throw new Error(`${stem}: ${job.status} ${job.error ?? ''}`);
    console.log(`${stem}: ${job.status}, trying again`);
  }
  for (const [k, image] of job.images.entries()) {
    writeFileSync(`${OUT}/${stem}-${k + 1}.png`, Buffer.from(await (await fetch(`${FLUX}/files/${id}/${image}`)).arrayBuffer()));
  }
  // one labelled strip per job for review
  const n = job.images.length;
  const inputs = Array.from({ length: n }, (_, k) => ['-i', `${OUT}/${stem}-${k + 1}.png`]).flat();
  const chain = `${Array.from({ length: n }, (_, k) => `[${k}]scale=-2:520[s${k}]`).join(';')};${Array.from({ length: n }, (_, k) => `[s${k}]`).join('')}hstack=inputs=${n}`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', chain, '-q:v', '4', `${OUT}/sheet-${stem}.jpg`]);
  console.log(`${stem}: ${n} takes`);
}

mkdirSync(OUT, { recursive: true });
const status = await api('/api/status');
if (status.running || status.queued) throw new Error('Flux Studio is busy with another job; not queueing behind it.');
await api('/api/settings', { freeAfter: false });
try {
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === 'stand') {
    for (const [i, [id, who]] of Object.entries(FIGURES).entries()) {
      await render({ model: 'klein', prompt: `${who}, ${STAND}; ${STYLE}`, aspect: '2:3', megapixels: 1, batch: 4, seed: 9300 + i }, `${id}-stand`);
    }
  } else if (mode === 'poses') {
    for (const pick of rest) {
      const [id, take] = pick.split('=');
      const ref = `data:image/png;base64,${readFileSync(`${OUT}/${id}-stand-${take}.png`).toString('base64')}`;
      for (const [j, [pose, text]] of Object.entries(POSES).entries()) {
        await render({ model: 'klein', mode: 'edit', images: [ref], prompt: text, aspect: pose === 'prone' ? '3:2' : '2:3', megapixels: 1, batch: 4, seed: 9400 + j }, `${id}-${pose}`);
      }
    }
  } else throw new Error('say "stand" or "poses <figure>=<take> ..."');
} finally {
  await api('/api/settings', { freeAfter: true }).catch(() => {});
}

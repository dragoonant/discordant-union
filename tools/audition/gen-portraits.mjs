// The nine merc portraits in the chosen look (direction 10: grounded realism), two takes each.
// Descriptions give age, build, colouring and kit in plain words, with no lettering-prone props.
//   node tools/audition/gen-portraits.mjs [--only <id>] [--seed 8000]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';

const OUT = 'audition/portraits';
const LOOK =
  'a photorealistic modern game-engine character render, physically based skin and cloth, soft overcast daylight, an out-of-focus misty pine valley behind, gritty and grounded, a restrained cinematic colour grade, ' +
  'head and shoulders centred in a square frame, facing the camera, plain unmarked clothing with no badges or writing, wordless and untitled, full-bleed';

export const PORTRAITS = [
  { id: 'vega', text: 'a woman mercenary marksman aged 34 from the Chilean coast, light brown skin, dark brown hair pulled back in a tight bun, calm narrow watchful eyes, unsmiling, a faded olive field jacket over a flak vest, a slate-blue neck scarf, the barrel of a scoped bolt-action rifle showing behind her right shoulder' },
  { id: 'brick', text: 'a very large broad-shouldered Norwegian man aged 41, a mercenary door-breacher, pale weathered skin, short copper-red hair and a full red beard, a broken nose and a lopsided half grin, a scuffed steel helmet pushed back on his head, a heavy olive plate-carrier vest over a grey shirt, an orange cloth band tied round his left upper arm, a pump-action shotgun resting on his right shoulder' },
  { id: 'okafor', text: 'a Nigerian trauma surgeon turned mercenary medic aged 38, dark brown skin, short black hair, clean-shaven, tired thoughtful eyes and a faint wry smile, a green field shirt under a flak vest, the wide canvas strap of a medical satchel across his chest, a green cloth band on his arm' },
  { id: 'wren', text: 'a slim Welsh woman aged 26, a mercenary scout, fair freckled skin, long hair dyed deep purple and worn loose, quick sharp eyes and a sideways smirk, a light grey hooded jacket under a flak vest, a compact submachine gun slung across her chest' },
  { id: 'sable', text: 'a Latvian career officer aged 45, pale skin, dark grey hair under a plain dark peaked field cap, a thin straight scar down his right cheek, a cold contemptuous stare, clean-shaven, a neatly pressed olive uniform jacket with a crimson neck scarf under a plate-carrier vest' },
  { id: 'rook', text: 'a South African demolition man aged 29, medium brown skin, a shaved bald head and a short black beard, a wide gleeful grin, a mustard-yellow scarf round his neck, a canvas bandolier of round hand grenades across his chest' },
  { id: 'mags', text: 'a Portuguese woman aged 36, a former coast-guard gunner, tanned weathered skin, short practical brown hair, a level unimpressed gaze, a faded teal work jacket with the collar up over a flak vest, a rifle sling over her shoulder' },
  { id: 'pike', text: 'an Irish soldier aged 61, pale deeply lined skin, thin grey hair and a short grey beard, tired kind pale-blue eyes, an old faded field jacket, a grey-green wool scarf, worn canvas webbing straps on his shoulders' },
  { id: 'nela', text: 'a young woman aged 23 from a river village, a hunter, lightly tanned skin, long brown hair in a loose braid over one shoulder, serious steady eyes, a moss-green wool hunting jacket, the wooden stock of an old hunting rifle showing behind her shoulder' },
];

if (process.argv[1].endsWith('gen-portraits.mjs')) {
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? dflt : process.argv[i + 1];
  };
  const only = arg('only', '');
  const seed0 = Number(arg('seed', 8000));
  const FLUX = 'http://127.0.0.1:7880';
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
  try {
    for (const [i, p] of PORTRAITS.entries()) {
      if (only && p.id !== only) continue;
      const names = [1, 2].map((k) => `${OUT}/${p.id}-${k}.jpg`);
      if (names.every(existsSync)) continue;
      const { id } = await api('/api/jobs', { model: 'klein', prompt: `a portrait of ${p.text}; ${LOOK}`, aspect: '1:1', megapixels: 1, batch: 2, seed: seed0 + i });
      let job;
      for (;;) {
        await sleep(1500);
        job = await api(`/api/jobs/${id}`);
        if (['done', 'failed', 'cancelled'].includes(job.status)) break;
      }
      if (job.status !== 'done') {
        console.log(`FAILED ${p.id}: ${job.error ?? job.status}`);
        continue;
      }
      for (const [k, image] of job.images.entries()) {
        const png = `${names[k]}.png`;
        writeFileSync(png, Buffer.from(await (await fetch(`${FLUX}/files/${id}/${image}`)).arrayBuffer()));
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '3', names[k]]);
        unlinkSync(png);
      }
      console.log(`${p.id}: ${job.images.length} takes`);
    }
  } finally {
    await api('/api/settings', { freeAfter: true }).catch(() => {});
  }
}

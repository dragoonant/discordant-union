// Battlefield surface textures in the chosen look (direction 10), through the local Flux Studio.
// Each is a straight-down photograph of one material; publish() then mirrors it into a 512 px sheet
// that repeats without a seam (four battlefield tiles across) in public/assets/tex/.
//   node tools/audition/gen-textures.mjs [--only <id>] [--seed 9000] [--take 1]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';

const RAW = 'audition/tex';
const DST = 'public/assets/tex';
const FRAME = 'a top-down orthographic photograph of one square patch of';
const END = 'filling the whole frame edge to edge, flat even overcast lighting with no cast shadows and no perspective, muted natural colours, a square game texture, wordless and untitled, full-bleed';

export const TEXTURES = [
  { id: 'grass', grade: 'eq=saturation=1.05:contrast=0.8:brightness=0.07,gblur=sigma=0.8,colorbalance=rm=0.03:gm=0.03:bm=-0.05', text: 'rough alpine meadow turf, short uneven grass with clover, a few dry tufts and tiny stones' },
  { id: 'dirt', grade: 'eq=saturation=0.8:contrast=0.85:brightness=-0.03', text: 'dry packed brown earth with scattered pebbles, small cracks and a little straw' },
  { id: 'road', grade: 'eq=saturation=0.25:contrast=0.85:brightness=-0.02,colorbalance=rm=0.04:bm=-0.04', text: 'an old grey gravel road surface, compacted stone chips and dust with a few larger stones' },
  { id: 'floor', text: 'worn bare timber floorboards running left to right, grey-brown planks with nail heads, scuffs and dust' },
  { id: 'plaster', grade: 'eq=saturation=0.9:contrast=0.85:brightness=-0.1,colorchannelmixer=rr=1.04:gg=0.95:bb=0.78', text: 'an old whitewashed plaster wall seen face on, rough trowelled lime plaster, hairline cracks, damp stains and a few chips showing stone' },
  { id: 'wood', text: 'weathered timber planks seen face on, rough-sawn grey-brown boards running left to right with knots and rusty nail heads' },
  { id: 'roof', grade: 'eq=contrast=0.9:brightness=-0.02,colorchannelmixer=rr=1.18:gg=0.84:bb=0.66', text: 'a flat roof covering of grey-brown bitumen felt strewn with fine gravel, patched seams and lichen' },
  { id: 'stone', grade: 'eq=saturation=0.45:contrast=0.9', text: 'a grey granite boulder surface, coarse grain, fractures, patches of moss and lichen' },
  { id: 'sack', text: 'stacked military sandbags seen face on, coarse tan hessian sacks in staggered rows, dusty and frayed' },
];

/** Crops the middle of a take and mirrors it two by two, so the sheet repeats with no seam. */
export function publish(id, take) {
  const grade = TEXTURES.find((t) => t.id === id)?.grade;
  mkdirSync(DST, { recursive: true });
  const chain = `crop=820:820,scale=256:256:flags=lanczos${grade ? `,${grade}` : ''},split=4[a][b][c][d];[b]hflip[b2];[c]vflip[c2];[d]hflip,vflip[d2];[a][b2]hstack[t];[c2][d2]hstack[u];[t][u]vstack`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${RAW}/${id}-${take}.jpg`, '-filter_complex', chain, '-q:v', '5', `${DST}/${id}.jpg`]);
}

if (process.argv[1].endsWith('gen-textures.mjs')) {
  if (process.argv.includes('--publish-only')) {
    // regrade and republish what is already rendered, without touching the studio
    for (const t of TEXTURES) publish(t.id, 1);
    console.log('republished');
    process.exit(0);
  }
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? dflt : process.argv[i + 1];
  };
  const only = arg('only', '');
  const seed0 = Number(arg('seed', 9000));
  const pickTake = Number(arg('take', 1));
  const FLUX = 'http://127.0.0.1:7880';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const api = async (path, body) => {
    const r = await fetch(FLUX + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
    return r.json();
  };
  mkdirSync(RAW, { recursive: true });
  const status = await api('/api/status');
  if (status.running || status.queued) throw new Error('Flux Studio is busy with another job; not queueing behind it.');
  await api('/api/settings', { freeAfter: false });
  try {
    for (const [i, t] of TEXTURES.entries()) {
      if (only && t.id !== only) continue;
      const names = [1, 2].map((k) => `${RAW}/${t.id}-${k}.jpg`);
      if (!names.every(existsSync)) {
        const { id } = await api('/api/jobs', { model: 'klein', prompt: `${FRAME} ${t.text}, ${END}`, aspect: '1:1', megapixels: 1, batch: 2, seed: seed0 + i });
        let job;
        for (;;) {
          await sleep(1500);
          job = await api(`/api/jobs/${id}`);
          if (['done', 'failed', 'cancelled'].includes(job.status)) break;
        }
        if (job.status !== 'done') {
          console.log(`FAILED ${t.id}`);
          continue;
        }
        for (const [k, image] of job.images.entries()) {
          const png = `${names[k]}.png`;
          writeFileSync(png, Buffer.from(await (await fetch(`${FLUX}/files/${id}/${image}`)).arrayBuffer()));
          execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-q:v', '3', names[k]]);
          unlinkSync(png);
        }
      }
      publish(t.id, pickTake);
      console.log(`${t.id}: published take ${pickTake}`);
    }
  } finally {
    await api('/api/settings', { freeAfter: true }).catch(() => {});
  }
}

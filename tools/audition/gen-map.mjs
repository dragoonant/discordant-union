// The strategic map in the chosen look (direction 10), made to fit the game's own sector grid.
// 1. Draws a block-out straight from src/campaign/world.ts: every sector's kind in its real square,
//    plus roads and the river. 2. Flux klein image-edit turns it into an aerial view, keeping the layout.
// The game draws the grid, names and markers on top, so neither picture carries any.
//   node tools/audition/gen-map.mjs [--blockout-only] [--seed 7100] [--batch 4]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const OUT = 'audition/map';
const S = 256; // pixels per sector in the block-out
const COLS = 5;
const ROWS = 4;
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? dflt : process.argv[i + 1] ?? true;
};

// sector kinds, in reading order, from the game's own table
const world = readFileSync('src/campaign/world.ts', 'utf8');
const cells = [...world.matchAll(/\['(forest|mine|checkpoint|fort|town|farm|depot|camp)', '([^']+)'/g)].map((m, i) => ({ kind: m[1], name: m[2], x: i % COLS, y: Math.floor(i / COLS) }));
if (cells.length !== COLS * ROWS) throw new Error(`expected ${COLS * ROWS} sectors in world.ts, found ${cells.length}`);
const at = (id) => cells['ABCDE'.indexOf(id[0]) + (Number(id[1]) - 1) * COLS];
const mid = (c) => [(c.x + 0.5) * S, (c.y + 0.5) * S];

// The game has no road or river data, so these are the map's own: roads join the places people hold,
// and the river runs under East Bridge, past Marrow and down through Low Ferry and River Farms.
const ROADS = [['A4', 'B4'], ['B4', 'C4'], ['B4', 'B3'], ['B3', 'B2'], ['B2', 'A2'], ['B2', 'B1'], ['B3', 'C3'], ['C3', 'C2'], ['C3', 'C4'], ['C2', 'D2'], ['D2', 'D1'], ['D1', 'E1'], ['D2', 'E2'], ['E2', 'E1'], ['E2', 'E3']];
const RIVER = [[5.05, 1.2], [4.5, 1.5], [4.05, 1.9], [3.6, 2.3], [3.25, 2.8], [2.9, 3.2], [2.5, 3.5], [1.9, 3.68], [1.45, 3.75], [1.15, 4.05]];

let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const between = (a, b) => a + rnd() * (b - a);
const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5;
const f = (n) => n.toFixed(0);
const pick = (list) => list[Math.floor(rnd() * list.length)];

// The edit pass follows the block-out's shapes closely: ruled squares come back as ruled squares.
// So only where things are is exact; every outline here is drawn loose and irregular.
function smooth(pts, close = false) {
  if (close) {
    const m = (i) => [(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2];
    let d = `M${f(m(0)[0])} ${f(m(0)[1])}`;
    for (let i = 1; i <= pts.length; i++) {
      const p = pts[i % pts.length];
      const q = m(i % pts.length);
      d += ` Q${f(p[0])} ${f(p[1])} ${f(q[0])} ${f(q[1])}`;
    }
    return `${d}Z`;
  }
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) d += ` Q${f(pts[i][0])} ${f(pts[i][1])} ${f((pts[i][0] + pts[i + 1][0]) / 2)} ${f((pts[i][1] + pts[i + 1][1]) / 2)}`;
  return `${d} L${f(pts.at(-1)[0])} ${f(pts.at(-1)[1])}`;
}
function blob(cx, cy, rx, ry, rough, fill, extra = '') {
  const n = 11;
  const pts = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + gauss() * rough;
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  });
  return `<path d="${smooth(pts, true)}" fill="${fill}" ${extra}/>`;
}
/** A wandering line between two points. */
function wander(a, b, sway) {
  const n = 5;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const off = i === 0 || i === n ? 0 : gauss() * sway;
    return [a[0] + dx * t + (-dy / len) * off, a[1] + dy * t + (dx / len) * off];
  });
}
function speckle(cx, cy, r, n, fills) {
  return Array.from({ length: n }, () => {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * r;
    return `<circle cx="${f(cx + Math.cos(a) * d)}" cy="${f(cy + Math.sin(a) * d)}" r="${between(2, 4.5).toFixed(1)}" fill="${pick(fills)}"/>`;
  }).join('');
}

function sector(c) {
  const [cx, cy] = mid(c);
  const out = [];
  if (c.kind === 'forest') {
    for (let i = 0; i < 4; i++) out.push(blob(cx + gauss() * 50, cy + gauss() * 50, between(105, 150), between(105, 150), 0.22, '#29401f'));
    out.push(speckle(cx, cy, 185, 1100, ['#1c2e17', '#34502b', '#243a1c']));
    if (c.name.includes('Fen')) for (let i = 0; i < 10; i++) out.push(blob(cx + gauss() * 85, cy + gauss() * 85, between(14, 40), between(9, 22), 0.3, '#4d6b63'));
  } else if (c.kind === 'farm') {
    const hues = ['#b9ad6b', '#a3b06a', '#c8bd86', '#8fa35c', '#b39a5c', '#7d9a55'];
    for (let g = 0; g < 4; g++) {
      const gx = cx + (g % 2 ? 58 : -58) + gauss() * 14;
      const gy = cy + (g < 2 ? -58 : 58) + gauss() * 14;
      const rot = between(-28, 28);
      let y = -52;
      while (y < 48) {
        const h = between(16, 34);
        let x = -52;
        while (x < 48) {
          const w = between(20, 48);
          out.push(`<rect x="${f(gx + x)}" y="${f(gy + y)}" width="${f(Math.max(4, Math.min(w, 52 - x) - 2))}" height="${f(h - 2)}" fill="${pick(hues)}" transform="rotate(${f(rot)} ${f(gx)} ${f(gy)})"/>`);
          x += w;
        }
        y += h;
      }
    }
    for (let i = 0; i < 4; i++) out.push(`<rect x="${f(cx + gauss() * 20)}" y="${f(cy + gauss() * 20)}" width="9" height="7" fill="#8a4a35"/>`);
  } else if (c.kind === 'town') {
    out.push(blob(cx, cy, 104, 92, 0.34, '#7d8a5c', 'opacity="0.45"'));
    const streets = [];
    // three lanes one way and three across, each set well apart, so the village is a loose net and not a star
    const turn = between(0, Math.PI);
    for (let i = 0; i < 6; i++) {
      const a = turn + (i < 3 ? 0 : Math.PI / 2) + between(-0.18, 0.18);
      const r = between(62, 100);
      const shift = ((i % 3) - 1) * between(30, 44) + gauss() * 6;
      const off = [-Math.sin(a) * shift, Math.cos(a) * shift];
      streets.push(wander([cx + off[0] - Math.cos(a) * r, cy + off[1] - Math.sin(a) * r * 0.85], [cx + off[0] + Math.cos(a) * r, cy + off[1] + Math.sin(a) * r * 0.85], 12));
    }
    for (const st of streets) out.push(`<path d="${smooth(st)}" fill="none" stroke="#b3ab92" stroke-width="3.5" stroke-linecap="round"/>`);
    for (const st of streets) {
      for (let i = 0; i < st.length - 1; i++) {
        const [a, b] = [st[i], st[i + 1]];
        const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0.1; t < 1; t += between(0.22, 0.4)) {
          for (const side of [-1, 1]) {
            if (rnd() < 0.25) continue;
            const px = a[0] + (b[0] - a[0]) * t + (-(b[1] - a[1]) / len) * side * between(7, 10);
            const py = a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * side * between(7, 10);
            const w = between(7, 12);
            const h = between(5, 8);
            out.push(`<rect x="${f(px - w / 2 - 2)}" y="${f(py - h / 2 + side * 7)}" width="${f(w + 4)}" height="${f(h + 3)}" fill="${pick(['#6f8a4c', '#86975a', '#9aa468'])}" transform="rotate(${f(ang)} ${f(px)} ${f(py)})"/>`);
            out.push(`<rect x="${f(px - w / 2)}" y="${f(py - h / 2)}" width="${f(w)}" height="${f(h)}" fill="${pick(['#9c4a33', '#8a4330', '#a65a3c', '#7d4030'])}" transform="rotate(${f(ang)} ${f(px)} ${f(py)})"/>`);
          }
        }
      }
    }
    out.push(`<rect x="${f(cx - 9)}" y="${f(cy - 7)}" width="18" height="13" fill="#b8b2a0"/>`);
  } else if (c.kind === 'mine') {
    const angular = (x, y, rx, ry, fill) => {
      const n = 8;
      const pts = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + 0.3;
        const k = 1 + gauss() * 0.24;
        return `${f(x + Math.cos(a) * rx * k)},${f(y + Math.sin(a) * ry * k)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="${fill}"/>`;
    };
    out.push(speckle(cx, cy, 165, 260, ['#2c4526', '#34502b']));
    out.push(blob(cx + 6, cy - 4, 112, 100, 0.3, '#857f70'));
    out.push(blob(cx - 30, cy - 40, 60, 48, 0.4, '#948c79'));
    ['#9a8663', '#84714f', '#6e5e43', '#584b37', '#40372a'].forEach((fill, i) => out.push(angular(cx + 14 + i * 7, cy + 4 + i * 5, 84 - i * 15, 70 - i * 13, fill)));
    out.push(`<path d="${smooth(wander([cx - 96, cy + 74], [cx + 40, cy + 30], 16))}" fill="none" stroke="#b7a57c" stroke-width="4"/>`);
    for (let i = 0; i < 3; i++) out.push(blob(cx - 84 + i * 26, cy + 86 - i * 8, between(14, 22), between(10, 16), 0.3, '#a39a84'));
    for (let i = 0; i < 4; i++) out.push(`<rect x="${f(cx - 110 + i * 15)}" y="${f(cy + 46 + gauss() * 6)}" width="11" height="8" fill="#5a5d5f" transform="rotate(-20 ${f(cx - 90)} ${f(cy + 50)})"/>`);
  } else if (c.kind === 'depot') {
    const t = `transform="rotate(-11 ${f(cx)} ${f(cy)})"`;
    out.push(speckle(cx, cy, 170, 140, ['#2c4526', '#34502b']));
    out.push(`<rect x="${cx - 82}" y="${cy - 72}" width="164" height="144" fill="#9a988f" ${t}/>`);
    for (let i = 0; i < 3; i++) out.push(`<rect x="${cx - 68}" y="${cy - 58 + i * 42}" width="90" height="27" fill="#5f6660" ${t}/>`);
    for (let i = 0; i < 6; i++) out.push(`<rect x="${cx + 36 + (i % 2) * 20}" y="${cy - 56 + Math.floor(i / 2) * 40}" width="13" height="25" fill="#55604a" ${t}/>`);
  } else if (c.kind === 'checkpoint') {
    out.push(speckle(cx, cy, 175, 420, ['#2f4a29', '#243a1c']));
    out.push(blob(cx, cy, 34, 28, 0.35, '#8c8a66', 'opacity="0.55"'));
    out.push(`<rect x="${cx - 24}" y="${cy - 26}" width="16" height="11" fill="#6a6f66"/><rect x="${cx + 8}" y="${cy + 12}" width="20" height="13" fill="#77705c"/><rect x="${cx - 16}" y="${cy + 14}" width="9" height="7" fill="#55604a"/>`);
  } else if (c.kind === 'fort') {
    const pts = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 60 : 100;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2 + 0.2;
      return `${f(cx + Math.cos(a) * r)},${f(cy + Math.sin(a) * r)}`;
    }).join(' ');
    out.push(blob(cx, cy, 122, 116, 0.12, '#6f7a55'));
    out.push(`<polygon points="${pts}" fill="#8b8778" stroke="#55524a" stroke-width="9"/><rect x="${cx - 28}" y="${cy - 24}" width="56" height="48" fill="#6b685d" transform="rotate(12 ${cx} ${cy})"/><rect x="${cx - 13}" y="${cy - 11}" width="26" height="22" fill="#4c4a43" transform="rotate(12 ${cx} ${cy})"/>`);
  } else if (c.kind === 'camp') {
    out.push(speckle(cx, cy, 180, 520, ['#2c4526', '#34502b']));
    out.push(blob(cx, cy, 64, 52, 0.4, '#84895c', 'opacity="0.6"'));
    for (let i = 0; i < 9; i++) out.push(`<rect x="${f(cx + gauss() * 38)}" y="${f(cy + gauss() * 30)}" width="15" height="10" fill="#c7bb8e" transform="rotate(${f(between(-30, 30))} ${f(cx)} ${f(cy)})"/>`);
  }
  return out.join('');
}

const W = COLS * S;
const H = ROWS * S;
// rolling ground under everything, so open country is not one flat green
const ground = Array.from({ length: 46 }, () => blob(between(0, W), between(0, H), between(60, 190), between(50, 150), 0.3, pick(['#566a40', '#6a7d4e', '#74805a', '#5a7046']), 'opacity="0.7"')).join('');
const soft = ['forest', 'checkpoint', 'camp', 'farm']; // drawn under the river
const roads = ROADS.map(([a, b]) => `<path d="${smooth(wander(mid(at(a)), mid(at(b)), 22))}" fill="none" stroke="#b7a57c" stroke-width="5" stroke-linecap="round"/>`).join('\n');
// a mountain river: more bends than the route alone gives, a pale gravel bed, and water that changes width
const course = [];
RIVER.forEach(([x, y], i) => {
  const loose = i > 0 && i < RIVER.length - 1 ? 14 : 0;
  course.push([x * S + gauss() * loose, y * S + gauss() * loose]);
  if (i < RIVER.length - 1) {
    const [nx, ny] = RIVER[i + 1];
    const [dx, dy] = [(nx - x) * S, (ny - y) * S];
    const len = Math.hypot(dx, dy);
    const side = (i % 2 ? 1 : -1) * between(14, 30);
    course.push([x * S + dx / 2 + (-dy / len) * side, y * S + dy / 2 + (dx / len) * side]);
  }
});
const bed = `<path d="${smooth(course)}" fill="none" stroke="#b5ad94" stroke-width="30" stroke-linecap="round"/>`;
const water = [];
for (let i = 0; i < course.length - 1; i++) {
  const seg = [course[Math.max(0, i - 1)], course[i], course[i + 1], course[Math.min(course.length - 1, i + 2)]];
  water.push(`<path d="${smooth(seg)}" fill="none" stroke="${pick(['#44696b', '#3d6468', '#4b7273'])}" stroke-width="${f(between(11, 21))}" stroke-linecap="round"/>`);
}
const bars = course.slice(1, -1).map(([x, y]) => blob(x + gauss() * 6, y + gauss() * 6, between(7, 13), between(3, 5), 0.3, '#cbc4ad')).join('');
const riverSvg = `${bed}${water.join('')}${bars}`;
const late = ['mine', 'fort']; // drawn over the roads, so a road stops at the rim or the wall
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#5f7347"/>
${ground}
${cells.filter((c) => soft.includes(c.kind)).map(sector).join('\n')}
${riverSvg}
${roads}
${cells.filter((c) => !soft.includes(c.kind) && !late.includes(c.kind)).map(sector).join('\n')}
${cells.filter((c) => late.includes(c.kind)).map(sector).join('\n')}
</svg>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/blockout.svg`, svg);
// ffmpeg here cannot read SVG, so headless Edge (present on every Windows 11 PC) takes the picture
const edge = `${process.env['ProgramFiles(x86)']}/Microsoft/Edge/Application/msedge.exe`;
execFileSync(edge, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--window-size=${W},${H}`, `--screenshot=${resolve(OUT, 'blockout.png')}`, pathToFileURL(resolve(OUT, 'blockout.svg')).href], { stdio: 'ignore' });
console.log(`${OUT}/blockout.png written from ${cells.length} sectors`);
if (arg('blockout-only', false)) process.exit(0);

const PROMPT =
  'Convert this colour-coded map sketch into a realistic high-altitude satellite photograph of the same mountain valley, about ten kilometres across, looking straight down. ' +
  'Keep exactly the same layout: every forest, field, village, quarry, pool, road, the river and the single star-shaped fort stay in the same place with the same shape and size, and nothing new is added. ' +
  'Dark green is dense pine forest canopy seen from very high up. The patchwork is farm fields. The red-brown specks along pale lanes are villages: tiled-roof houses with small gardens along winding streets. ' +
  'The stepped brown and grey shapes are open-cast quarries cut in benches into bare rocky hillsides, with spoil heaps and a few sheds. ' +
  'The grey block with sheds is a depot yard, the grey star is an old stone fort. The teal band on pale gravel is a shallow fast mountain river with gravel bars and white water. ' +
  'Everything between is green alpine meadow and rough pasture dotted with single trees, never bare sand or desert. ' +
  'Clear overcast daylight, no haze, no clouds, muted natural colours. No grid lines, no borders, no labels, wordless and untitled, full-bleed.';

const FLUX = 'http://127.0.0.1:7880';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (path, body) => {
  const r = await fetch(FLUX + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
  return r.json();
};
const status = await api('/api/status');
if (status.running || status.queued) throw new Error('Flux Studio is busy with another job; not queueing behind it.');

const seedArg = Number(arg('seed', 7100));
const batch = Number(arg('batch', 4));
const ref = `data:image/png;base64,${readFileSync(`${OUT}/blockout.png`).toString('base64')}`;
const t0 = Date.now();
const { id } = await api('/api/jobs', { model: 'klein', mode: 'edit', images: [ref], prompt: PROMPT, aspect: '4:3', megapixels: 2, batch, seed: seedArg });
let job;
for (;;) {
  await sleep(2000);
  job = await api(`/api/jobs/${id}`);
  if (['done', 'failed', 'cancelled'].includes(job.status)) break;
}
if (job.status !== 'done') throw new Error(`map job ${job.status}: ${job.error ?? ''}`);
for (const [k, image] of job.images.entries()) {
  const png = `${OUT}/raw-${seedArg}-${k + 1}.png`;
  writeFileSync(png, Buffer.from(await (await fetch(`${FLUX}/files/${id}/${image}`)).arrayBuffer()));
  // an image edit picks its own size (1616x1296 for this block-out), so every take is fitted to the grid's 5:4 here
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-vf', 'scale=1600:1280', '-q:v', '2', `${OUT}/map-${seedArg}-${k + 1}.jpg`]);
  unlinkSync(png);
}
console.log(`${job.images.length} map takes in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

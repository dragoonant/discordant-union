/**
 * Sound. Recorded effects and music are loaded from `assets/audio/` when they are there; every effect
 * also has a small Web Audio stand-in, so a build without the files (the single-file one, opened from
 * disk) still makes noise instead of going silent.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;

const BASE = `${import.meta.env.BASE_URL}assets/audio/`;

/** Every recorded effect the game knows how to play, and how many takes of it exist. */
const SAMPLES: Record<string, number> = {
  'shot-pistol': 1, 'shot-smg': 1, 'shot-carbine': 1, 'shot-rifle': 1, 'shot-shotgun': 1, 'shot-lmg': 1,
  explosion: 1, distant: 1, reload: 1, hit: 1, ricochet: 1, wood: 1, steps: 1, climb: 1, bandage: 1, loot: 1, interrupt: 1, 'interrupt-sting': 1,
};
const buffers = new Map<string, AudioBuffer[]>();

export type MusicState = 'title' | 'map' | 'tense' | 'battle' | 'victory' | 'defeat';
const VOICE_BASE = `${import.meta.env.BASE_URL}assets/voice/`;
const LOOPS: Record<MusicState, boolean> = { title: true, map: true, tense: true, battle: true, victory: false, defeat: false };
const MUSIC_GAIN = 0.32;
const tracks = new Map<MusicState, HTMLAudioElement>();
let musicNow: MusicState | null = null;
let fadeTimer = 0;
/** Tracks whose file turned out not to be there: the next calmer one plays instead. */
const missing = new Set<MusicState>();
const STAND_IN: Partial<Record<MusicState, MusicState>> = { battle: 'tense', tense: 'map', title: 'map' };
let bed: HTMLAudioElement | null = null;
let bedKind: 'day' | 'night' | null = null;
const BED_GAIN = 0.35;
let lastSteps = 0;

async function loadSample(id: string, takes: number) {
  const list: AudioBuffer[] = [];
  for (let k = 1; k <= takes; k++) {
    try {
      const r = await fetch(`${BASE}${id}${takes > 1 ? `-${k}` : ''}.mp3`);
      if (!r.ok || !r.headers.get('content-type')?.startsWith('audio')) continue;
      list.push(await ctx!.decodeAudioData(await r.arrayBuffer()));
    } catch {
      // no file: the stand-in plays for this effect
    }
  }
  if (list.length) buffers.set(id, list);
}

export function initAudio() {
  // the first call comes from a click, which is also what lets music that was asked for earlier start
  const el = musicNow && tracks.get(musicNow);
  if (el && el.paused) void el.play().catch(() => {});
  if (bed?.paused) void bed.play().catch(() => {});
  if (ctx) return void ctx.resume();
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
    for (const [id, takes] of Object.entries(SAMPLES)) void loadSample(id, takes);
  } catch {
    ctx = null; // no audio available: the game simply plays silent
  }
}

export function toggleMute(): boolean {
  muted = !muted;
  for (const el of tracks.values()) el.muted = muted;
  if (bed) bed.muted = muted;
  return muted;
}

/** Plays a recorded effect and says whether it had one to play. */
function sample(id: string, gain = 1, rate = 1): boolean {
  const list = buffers.get(id);
  if (!ctx || !master || !list) return false;
  if (muted) return true;
  const src = ctx.createBufferSource();
  src.buffer = list[Math.floor(Math.random() * list.length)];
  src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g).connect(master);
  src.start();
  return true;
}

function noise(dur: number, freq: number, gain: number, q = 0.7, type: BiquadFilterType = 'lowpass') {
  if (!ctx || !master || muted) return;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master);
  src.start();
}

function tone(from: number, to: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  if (!ctx || !master || muted) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + dur);
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g).connect(master);
  o.start();
  o.stop(ctx.currentTime + dur);
}

/** Stand-in shot shapes, by the recording each weapon uses. */
const SHOT: Record<string, [dur: number, freq: number, gain: number]> = {
  pistol: [0.12, 2600, 0.7],
  smg: [0.09, 3000, 0.6],
  carbine: [0.16, 2200, 0.85],
  rifle: [0.3, 1500, 1],
  shotgun: [0.34, 900, 1.1],
  lmg: [0.18, 1900, 0.95],
};
/** Which recording each weapon fires with, and how it is pitched and levelled. */
const VOICE_OF: Record<string, [kind: string, gain: number, rate: number]> = {
  pistol: ['pistol', 0.8, 1],
  spistol: ['pistol', 0.25, 1.5],
  revolver: ['pistol', 1, 0.82],
  smg: ['smg', 0.8, 1],
  sawnoff: ['shotgun', 1, 1.1],
  shotgun: ['shotgun', 1, 1],
  carbine: ['carbine', 0.9, 1.05],
  arifle: ['carbine', 0.95, 0.95],
  lmg: ['lmg', 1, 1],
  rifle: ['rifle', 1, 1],
  brifle: ['rifle', 1, 1.12],
  sniper: ['rifle', 1.1, 0.88],
};

export const sfx = {
  shot(weapon: string) {
    const [kind, gain, rate] = VOICE_OF[weapon] ?? VOICE_OF.pistol;
    if (sample(`shot-${kind}`, gain, rate)) return;
    const [d, f, g] = SHOT[kind];
    noise(d, f, g * gain);
    tone(180, 50, d * 0.8, g * gain * 0.5, 'triangle');
  },
  distant: () => sample('distant', 0.6) || noise(0.35, 420, 0.35),
  hit: () => sample('hit', 0.8) || (noise(0.08, 700, 0.5), tone(140, 60, 0.12, 0.4)),
  thud: (kind = 'wall') => sample(kind === 'wall' ? 'ricochet' : 'wood', 0.55) || noise(0.1, 1800, 0.25, 2, 'bandpass'),
  explosion: () => sample('explosion', 1.2) || (noise(0.9, 380, 1.4), tone(90, 28, 0.7, 0.9)),
  /** One recording covers a few paces, so it is not started again while it is still running. */
  step() {
    const now = performance.now();
    if (buffers.has('steps')) {
      if (now - lastSteps < 2200) return;
      lastSteps = now;
      sample('steps', 0.45);
    } else noise(0.04, 500, 0.08);
  },
  climb: () => sample('climb', 0.5) || noise(0.2, 600, 0.15),
  reload: () => sample('reload', 0.6) || (noise(0.03, 3500, 0.3, 4, 'bandpass'), setTimeout(() => noise(0.04, 2500, 0.35, 4, 'bandpass'), 140)),
  aid: () => sample('bandage', 0.6) || noise(0.3, 2400, 0.12, 1, 'bandpass'),
  loot: () => sample('loot', 0.5) || noise(0.12, 1500, 0.15, 2, 'bandpass'),
  click: () => tone(900, 700, 0.04, 0.08, 'square'),
  // a weapon snapped up, with a drum sting under it
  interrupt: () => [sample('interrupt', 0.9), sample('interrupt-sting', 0.6)].some(Boolean) || (tone(520, 780, 0.12, 0.25, 'square'), setTimeout(() => tone(780, 1040, 0.16, 0.25, 'square'), 110)),
  bad: () => tone(300, 150, 0.3, 0.25, 'sawtooth'),
  zip: () => noise(0.18, 3000, 0.2, 3, 'bandpass'),
};

function track(state: MusicState): HTMLAudioElement {
  let el = tracks.get(state);
  if (!el) {
    el = new Audio(`${BASE}music-${state}.mp3`);
    el.loop = LOOPS[state];
    el.volume = 0;
    el.preload = 'auto';
    el.addEventListener('error', () => {
      missing.add(state);
      if (musicNow === state) music(state);
    });
    tracks.set(state, el);
  }
  return el;
}

/** Cross-fades to the music for a state. A missing file simply plays nothing. */
export function music(asked: MusicState | null) {
  let state = asked;
  while (state && missing.has(state)) state = STAND_IN[state] ?? null;
  if (state === musicNow) return;
  musicNow = state;
  if (state) {
    const el = track(state);
    el.muted = muted;
    if (!LOOPS[state]) el.currentTime = 0;
    void el.play().catch(() => {});
  }
  clearInterval(fadeTimer);
  fadeTimer = window.setInterval(() => {
    let moving = false;
    for (const [s, el] of tracks) {
      const want = s === musicNow ? MUSIC_GAIN : 0;
      const next = el.volume + Math.sign(want - el.volume) * Math.min(0.02, Math.abs(want - el.volume));
      el.volume = Math.max(0, Math.min(1, next));
      if (el.volume !== want) moving = true;
      else if (want === 0 && !el.paused) el.pause();
    }
    if (!moving) clearInterval(fadeTimer);
  }, 50);
}

/** The outdoor bed under a battle: day or night, or nothing on the map screen. */
export function ambience(kind: 'day' | 'night' | null) {
  if (kind === bedKind) return;
  bedKind = kind;
  bed?.pause();
  bed = null;
  if (!kind) return;
  bed = new Audio(`${BASE}ambience-${kind}.mp3`);
  bed.loop = true;
  bed.volume = BED_GAIN;
  bed.muted = muted;
  void bed.play().catch(() => {});
}

/** Which lines have a recording, once the list has loaded. Anyone not in it speaks in text alone. */
let clips: Set<string> | null = null;
const speech = new Map<string, Promise<AudioBuffer | null>>();
let talking: { who: string; until: number } | null = null;
let queued: { who: string; clip: string; by: number } | null = null;

async function loadClipList() {
  clips = new Set();
  try {
    const r = await fetch(`${VOICE_BASE}lines.json`);
    if (r.ok) clips = new Set((await r.json()) as string[]);
  } catch {
    // no recordings with this build
  }
}

// asked for at once, so the list is in before the first battle can start
if (typeof document !== 'undefined') void loadClipList();

function clip(id: string): Promise<AudioBuffer | null> {
  let p = speech.get(id);
  if (!p) {
    p = fetch(`${VOICE_BASE}${id}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
      .then((b) => ctx!.decodeAudioData(b))
      .catch(() => null);
    speech.set(id, p);
  }
  return p;
}

/**
 * Says a line aloud: the first of these recordings that exists. One voice at a time. A line that comes
 * up while someone is talking waits its turn, and is dropped if the moment has passed.
 */
export function speak(who: string, options: string[]) {
  if (!ctx || !master || muted || !clips) return;
  const id = options.find((o) => clips!.has(o));
  if (id) void utter(who, id, performance.now() + 1800);
}

async function utter(who: string, id: string, by: number) {
  const now = performance.now();
  if (talking && talking.until > now) {
    if (talking.until > by) return;
    queued = { who, clip: id, by };
    return;
  }
  const mine = (talking = { who, until: now + 1500 }); // held while the recording loads
  const buffer = await clip(id);
  if (!buffer || !ctx || !master || muted) {
    if (talking === mine) talking = null;
    return next();
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const g = ctx.createGain();
  g.gain.value = 1.5;
  src.connect(g).connect(master);
  mine.until = performance.now() + buffer.duration * 1000;
  src.onended = () => {
    if (talking === mine) talking = null;
    next();
  };
  src.start();
}

function next() {
  const q = queued;
  queued = null;
  if (q && performance.now() <= q.by) void utter(q.who, q.clip, q.by);
}

/** Sound effects made on the fly with Web Audio, so there are no files to load. */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;

export function initAudio() {
  if (ctx) return void ctx.resume();
  try {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  } catch {
    ctx = null; // no audio available: the game simply plays silent
  }
}
export function toggleMute(): boolean {
  muted = !muted;
  return muted;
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

const SHOT: Record<string, [dur: number, freq: number, gain: number]> = {
  pistol: [0.12, 2600, 0.7],
  smg: [0.09, 3000, 0.6],
  carbine: [0.16, 2200, 0.85],
  rifle: [0.3, 1500, 1],
  shotgun: [0.34, 900, 1.1],
};

export const sfx = {
  shot(weapon: string) {
    const [d, f, g] = SHOT[weapon] ?? SHOT.pistol;
    noise(d, f, g);
    tone(180, 50, d * 0.8, g * 0.5, 'triangle');
  },
  distant: () => noise(0.35, 420, 0.35),
  hit: () => (noise(0.08, 700, 0.5), tone(140, 60, 0.12, 0.4)),
  thud: () => noise(0.1, 1800, 0.25, 2, 'bandpass'),
  explosion: () => (noise(0.9, 380, 1.4), tone(90, 28, 0.7, 0.9)),
  step: () => noise(0.04, 500, 0.08),
  reload: () => (noise(0.03, 3500, 0.3, 4, 'bandpass'), setTimeout(() => noise(0.04, 2500, 0.35, 4, 'bandpass'), 140)),
  click: () => tone(900, 700, 0.04, 0.08, 'square'),
  interrupt: () => (tone(520, 780, 0.12, 0.25, 'square'), setTimeout(() => tone(780, 1040, 0.16, 0.25, 'square'), 110)),
  bad: () => tone(300, 150, 0.3, 0.25, 'sawtooth'),
  zip: () => noise(0.18, 3000, 0.2, 3, 'bandpass'),
};

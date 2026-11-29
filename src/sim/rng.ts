export interface Rand {
  /** Uniform in [0, 1). */
  next(): number;
}

/** Small seeded generator (mulberry32) so fights are reproducible in tests. */
export class RNG implements Rand {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export const randInt = (r: Rand, n: number) => Math.floor(r.next() * n);
export const randRange = (r: Rand, a: number, b: number) => a + r.next() * (b - a);

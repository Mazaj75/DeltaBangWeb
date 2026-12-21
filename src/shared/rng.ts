/** A small seeded random number generator (mulberry32), so seeded games replay exactly. */
export class Rng {
  private state: number;

  constructor(seed = 0) {
    this.state = seed === 0 ? Rng.freshSeed() : seed >>> 0;
  }

  static freshSeed(): number {
    const g = globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } };
    if (g.crypto?.getRandomValues) {
      const a = new Uint32Array(1);
      g.crypto.getRandomValues(a);
      return a[0] || 1;
    }
    return (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
  }

  seed(value: number): void {
    this.state = value >>> 0;
  }

  /** A float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** An integer from `from` to `to`, both included. */
  range(from: number, to: number): number {
    return from + Math.floor(this.next() * (to - from + 1));
  }

  /** Fisher-Yates shuffle in place. */
  shuffle<T>(items: T[]): void {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.range(0, i);
      const swap = items[i];
      items[i] = items[j];
      items[j] = swap;
    }
  }
}

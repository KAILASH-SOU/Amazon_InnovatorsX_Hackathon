/**
 * RandomSource adapters for production CSPRNG (crypto.getRandomValues) and deterministic tests.
 * Never uses Math.random().
 */
import type { RandomSource } from './types';

/**
 * Cryptographically secure RandomSource using rejection sampling over Web Crypto API
 * (`globalThis.crypto.getRandomValues`, available in Node 20+ and all modern browsers).
 */
export class CryptoRandomSource implements RandomSource {
  nextInt(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
      throw new RangeError(`maxExclusive must be a positive integer, got ${String(maxExclusive)}`);
    }
    if (maxExclusive === 1) {
      return 0;
    }

    const cryptoApi = globalThis.crypto;
    if (typeof cryptoApi.getRandomValues !== 'function') {
      throw new Error('crypto.getRandomValues is unavailable in this runtime');
    }

    // Rejection sampling avoids modulo bias across the 32-bit unsigned range.
    const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
    const buf = new Uint32Array(1);
    for (;;) {
      cryptoApi.getRandomValues(buf);
      const value = buf[0] ?? 0;
      if (value < limit) {
        return value % maxExclusive;
      }
    }
  }
}

/**
 * Deterministic Mulberry32 PRNG for repeatable unit and property-based tests.
 */
export class SeededRandomSource implements RandomSource {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  nextInt(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
      throw new RangeError(`maxExclusive must be a positive integer, got ${String(maxExclusive)}`);
    }
    if (maxExclusive === 1) {
      return 0;
    }

    // Rejection sampling over 32-bit Mulberry32 output.
    const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
    for (;;) {
      const value = this.nextUint32();
      if (value < limit) {
        return value % maxExclusive;
      }
    }
  }

  private nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }
}

/**
 * Fisher-Yates shuffle returning a new array using the supplied RandomSource.
 */
export function shuffleCopy<T>(items: readonly T[], rng: RandomSource): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.nextInt(i + 1);
    const tmp = copy[i];
    const swapVal = copy[j];
    if (tmp !== undefined && swapVal !== undefined) {
      copy[i] = swapVal;
      copy[j] = tmp;
    }
  }
  return copy;
}

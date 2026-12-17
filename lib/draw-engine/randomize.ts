/**
 * Near-uniform randomization over valid bipartite matchings via 2-swaps and 3-cycles,
 * with optional mutual-pair (A <-> B) avoidance and fallback flagging.
 * Note: This Markov chain produces near-uniform (not provably uniform) samples.
 */
import { isEdgeAllowed } from './constraints';
import type { Constraint, MemberId, RandomSource } from './types';

export interface RandomizeResult {
  readonly assignments: ReadonlyMap<MemberId, MemberId>;
  readonly mutualPairCount: number;
  readonly mutualPairsAvoided: boolean;
}

function memberAt(members: readonly MemberId[], idx: number): MemberId {
  const value = members[idx];
  if (value === undefined) {
    throw new RangeError(`Member index ${String(idx)} out of bounds`);
  }
  return value;
}

/**
 * Counts unordered 2-cycles {a, b} where a -> b and b -> a.
 */
export function countMutualPairs(assignments: ReadonlyMap<MemberId, MemberId>): number {
  let count = 0;
  for (const [giver, receiver] of assignments.entries()) {
    if (giver < receiver && assignments.get(receiver) === giver) {
      count++;
    }
  }
  return count;
}

function countMutualPairsInPerm(perm: Int32Array): number {
  let count = 0;
  for (let i = 0; i < perm.length; i++) {
    const j = perm[i] ?? -1;
    if (i < j && perm[j] === i) {
      count++;
    }
  }
  return count;
}

/**
 * Applies random valid 2-swaps and 3-cycles to mix an initial perfect matching.
 * When `avoidMutualPairs` is enabled, prefers moves that reduce 2-cycles and falls back
 * gracefully with `mutualPairsAvoided: false` if the constraint graph forces 2-cycles.
 */
export function randomizeMatching(
  members: readonly MemberId[],
  pairG: Int32Array,
  constraints: readonly Constraint[],
  rng: RandomSource,
  options?: { readonly avoidMutualPairs?: boolean; readonly swapRounds?: number },
): RandomizeResult {
  const n = members.length;
  const perm = new Int32Array(pairG);
  const avoidMutualPairs = options?.avoidMutualPairs ?? false;
  const rounds = options?.swapRounds ?? Math.max(200, n * n * 4);

  const allowed = (gIdx: number, rIdx: number): boolean =>
    isEdgeAllowed(memberAt(members, gIdx), memberAt(members, rIdx), constraints);

  function tryTwoSwap(a: number, b: number, rejectMutualIncrease: boolean): boolean {
    if (a === b) return false;
    const ra = perm[a] ?? -1;
    const rb = perm[b] ?? -1;
    if (!allowed(a, rb) || !allowed(b, ra)) return false;

    const before = rejectMutualIncrease ? countMutualPairsInPerm(perm) : 0;
    perm[a] = rb;
    perm[b] = ra;
    if (rejectMutualIncrease && countMutualPairsInPerm(perm) > before) {
      perm[a] = ra;
      perm[b] = rb;
      return false;
    }
    return true;
  }

  function tryThreeCycle(a: number, b: number, c: number, rejectMutualIncrease: boolean): boolean {
    if (a === b || b === c || a === c) return false;
    const ra = perm[a] ?? -1;
    const rb = perm[b] ?? -1;
    const rc = perm[c] ?? -1;
    if (!allowed(a, rb) || !allowed(b, rc) || !allowed(c, ra)) return false;

    const before = rejectMutualIncrease ? countMutualPairsInPerm(perm) : 0;
    perm[a] = rb;
    perm[b] = rc;
    perm[c] = ra;
    if (rejectMutualIncrease && countMutualPairsInPerm(perm) > before) {
      perm[a] = ra;
      perm[b] = rb;
      perm[c] = rc;
      return false;
    }
    return true;
  }

  if (avoidMutualPairs && n >= 3) {
    eliminateMutualPairsGreedy(n, perm, allowed);
  }

  let bestPerm = new Int32Array(perm);
  let bestMutual = countMutualPairsInPerm(perm);

  for (let step = 0; step < rounds; step++) {
    const useThreeCycle = n >= 3 && rng.nextInt(2) === 1;
    if (useThreeCycle) {
      const a = rng.nextInt(n);
      const b = rng.nextInt(n);
      const c = rng.nextInt(n);
      tryThreeCycle(a, b, c, avoidMutualPairs && bestMutual === 0);
    } else if (n >= 2) {
      const a = rng.nextInt(n);
      const b = rng.nextInt(n);
      tryTwoSwap(a, b, avoidMutualPairs && bestMutual === 0);
    }

    if (avoidMutualPairs) {
      const curMutual = countMutualPairsInPerm(perm);
      if (curMutual < bestMutual) {
        bestMutual = curMutual;
        bestPerm = new Int32Array(perm);
      }
    }
  }

  const finalPerm = avoidMutualPairs && countMutualPairsInPerm(perm) > bestMutual ? bestPerm : perm;
  if (avoidMutualPairs && countMutualPairsInPerm(finalPerm) > 0 && n >= 3) {
    eliminateMutualPairsGreedy(n, finalPerm, allowed);
  }

  const assignments = new Map<MemberId, MemberId>();
  for (let g = 0; g < n; g++) {
    assignments.set(memberAt(members, g), memberAt(members, finalPerm[g] ?? -1));
  }

  const mutualPairCount = countMutualPairs(assignments);
  return {
    assignments,
    mutualPairCount,
    mutualPairsAvoided: !avoidMutualPairs || mutualPairCount === 0,
  };
}

function eliminateMutualPairsGreedy(
  n: number,
  perm: Int32Array,
  allowed: (gIdx: number, rIdx: number) => boolean,
): void {
  let improved = true;
  while (improved) {
    improved = false;
    const before = countMutualPairsInPerm(perm);
    if (before === 0) return;

    for (let a = 0; a < n && !improved; a++) {
      const b = perm[a] ?? -1;
      if (a >= b || perm[b] !== a) continue;

      for (let c = 0; c < n; c++) {
        if (c === a || c === b) continue;
        const rc = perm[c] ?? -1;
        if (allowed(a, rc) && allowed(c, b)) {
          perm[a] = rc;
          perm[c] = b;
          if (countMutualPairsInPerm(perm) < before) {
            improved = true;
            break;
          }
          perm[a] = b;
          perm[c] = rc;
        }
        if (allowed(b, rc) && allowed(c, a)) {
          perm[b] = rc;
          perm[c] = a;
          if (countMutualPairsInPerm(perm) < before) {
            improved = true;
            break;
          }
          perm[b] = a;
          perm[c] = rc;
        }
      }
    }
  }
}

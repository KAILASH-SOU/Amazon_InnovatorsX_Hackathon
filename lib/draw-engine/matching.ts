/**
 * Bipartite maximum matching (Hopcroft-Karp) and Hall-condition violator discovery.
 * Pure TypeScript with zero external dependencies.
 */
import { isEdgeAllowed } from './constraints';
import { shuffleCopy } from './rng';
import type { Constraint, DrawError, HallViolation, MemberId, RandomSource, Result } from './types';

export interface MatchingResult {
  readonly matchedCount: number;
  readonly pairG: Int32Array;
  readonly pairR: Int32Array;
}

function memberAt(members: readonly MemberId[], idx: number): MemberId {
  const value = members[idx];
  if (value === undefined) {
    throw new RangeError(`Member index ${String(idx)} out of bounds`);
  }
  return value;
}

/**
 * Validates that there are at least 2 unique members in the exchange.
 */
export function validateMembers(
  members: readonly MemberId[],
): Result<readonly MemberId[], DrawError> {
  if (members.length < 2) {
    return {
      ok: false,
      error: {
        code: 'TOO_FEW_MEMBERS',
        message: 'At least 2 active participants are required for a Secret Santa draw.',
        count: members.length,
      },
    };
  }

  const seen = new Set<MemberId>();
  for (const memberId of members) {
    if (seen.has(memberId)) {
      return {
        ok: false,
        error: {
          code: 'DUPLICATE_MEMBER',
          message: `Duplicate participant ID detected: ${memberId}`,
          memberId,
        },
      };
    }
    seen.add(memberId);
  }

  return { ok: true, value: members };
}

/**
 * Builds directed allowed-receiver adjacency lists indexed by member position.
 * Shuffles edge order when a RandomSource is provided so initial matchings vary by seed.
 */
export function buildAllowedAdjacency(
  members: readonly MemberId[],
  constraints: readonly Constraint[],
  rng?: RandomSource,
): number[][] {
  const n = members.length;
  const adj: number[][] = [];
  for (let g = 0; g < n; g++) {
    const giver = memberAt(members, g);
    const neighbors: number[] = [];
    for (let r = 0; r < n; r++) {
      if (isEdgeAllowed(giver, memberAt(members, r), constraints)) {
        neighbors.push(r);
      }
    }
    adj.push(rng ? shuffleCopy(neighbors, rng) : neighbors);
  }
  return adj;
}

/**
 * Computes a maximum cardinality bipartite matching via Hopcroft-Karp in O(E * sqrt(V)).
 */
export function findMaximumMatching(
  n: number,
  adj: readonly (readonly number[])[],
): MatchingResult {
  const pairG = new Int32Array(n).fill(-1);
  const pairR = new Int32Array(n).fill(-1);
  const dist = new Int32Array(n);
  const queue = new Int32Array(n);
  let matchedCount = 0;

  function bfs(): boolean {
    let head = 0;
    let tail = 0;
    let foundAugmenting = false;

    for (let g = 0; g < n; g++) {
      if ((pairG[g] ?? -1) === -1) {
        dist[g] = 0;
        queue[tail++] = g;
      } else {
        dist[g] = -1;
      }
    }

    while (head < tail) {
      const g = queue[head++] ?? 0;
      const nextDist = (dist[g] ?? -1) + 1;
      const neighbors = adj[g] ?? [];
      for (const r of neighbors) {
        const matchedG = pairR[r] ?? -1;
        if (matchedG === -1) {
          foundAugmenting = true;
        } else if ((dist[matchedG] ?? -1) === -1) {
          dist[matchedG] = nextDist;
          queue[tail++] = matchedG;
        }
      }
    }

    return foundAugmenting;
  }

  function dfs(g: number): boolean {
    const targetDist = (dist[g] ?? -1) + 1;
    const neighbors = adj[g] ?? [];
    for (const r of neighbors) {
      const matchedG = pairR[r] ?? -1;
      if (matchedG === -1 || ((dist[matchedG] ?? -1) === targetDist && dfs(matchedG))) {
        pairG[g] = r;
        pairR[r] = g;
        return true;
      }
    }
    dist[g] = -1;
    return false;
  }

  while (bfs()) {
    for (let g = 0; g < n; g++) {
      if ((pairG[g] ?? -1) === -1 && dfs(g)) {
        matchedCount++;
      }
    }
  }

  return { matchedCount, pairG, pairR };
}

/**
 * Finds an exact Hall-condition violator S from an alternating-path BFS starting
 * at an unmatched giver in a maximum matching. Because no augmenting path exists,
 * every reachable receiver is matched back into S, guaranteeing |S| = |N(S)| + 1.
 */
export function findHallViolation(
  members: readonly MemberId[],
  adj: readonly (readonly number[])[],
  pairG: Int32Array,
  pairR: Int32Array,
  formatMemberName?: (id: MemberId) => string,
): HallViolation {
  const n = members.length;
  let startG = -1;
  for (let g = 0; g < n; g++) {
    if ((pairG[g] ?? -1) === -1) {
      startG = g;
      break;
    }
  }

  if (startG === -1) {
    throw new Error('findHallViolation called on a complete matching');
  }

  const visitedG = new Set<number>([startG]);
  const visitedR = new Set<number>();
  const queue: number[] = [startG];

  for (let head = 0; head < queue.length; head++) {
    const g = queue[head] ?? startG;
    const neighbors = adj[g] ?? [];
    for (const r of neighbors) {
      if (!visitedR.has(r)) {
        visitedR.add(r);
        const matchedG = pairR[r] ?? -1;
        if (matchedG !== -1 && !visitedG.has(matchedG)) {
          visitedG.add(matchedG);
          queue.push(matchedG);
        }
      }
    }
  }

  const offendingGivers = Array.from(visitedG).map((idx) => memberAt(members, idx));
  const allowedReceivers = Array.from(visitedR).map((idx) => memberAt(members, idx));

  const label = formatMemberName ?? ((id: MemberId) => id);
  const giverNames = offendingGivers.map(label).join(', ');
  const receiverNames = allowedReceivers.map(label).join(', ');
  const k = offendingGivers.length;
  const m = allowedReceivers.length;

  const explanation =
    m === 0
      ? `Draw impossible: 1 person (${giverNames}) can only give to 0 people (no eligible receivers).`
      : `Draw impossible: these ${String(k)} people (${giverNames}) can only give to these ${String(m)} people (${receiverNames}).`;

  return {
    offendingGivers,
    allowedReceivers,
    explanation,
  };
}

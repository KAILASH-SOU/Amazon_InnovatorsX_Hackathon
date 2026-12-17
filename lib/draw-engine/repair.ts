/**
 * Shortest-path BFS dropout repair supporting MINIMAL, BALANCED, and FULL_REDRAW privacy levels.
 * Preserves maximal existing assignments when MINIMAL/BALANCED is chosen and reports Hall violations if infeasible.
 */
import { isEdgeAllowed } from './constraints';
import { buildAllowedAdjacency, findHallViolation, validateMembers } from './matching';
import { countMutualPairs } from './randomize';
import { shuffleCopy } from './rng';
import type {
  Constraint,
  DrawError,
  DrawOptions,
  DrawSuccess,
  MemberId,
  RandomSource,
  RepairOptions,
  RepairSuccess,
  Result,
} from './types';
import { drawAssignments } from './index';

function memberAt(members: readonly MemberId[], idx: number): MemberId {
  const value = members[idx];
  if (value === undefined) {
    throw new RangeError(`Member index ${String(idx)} out of bounds`);
  }
  return value;
}

/**
 * Repairs a Secret Santa draw after `dropoutId` leaves.
 * Let P be the giver who drew `dropoutId` and S be the person `dropoutId` was giving to.
 * Uses unweighted BFS on the bipartite residual graph from P to S to minimize changed assignments.
 */
export function repairAfterDropout(
  members: readonly MemberId[],
  currentAssignments: ReadonlyMap<MemberId, MemberId>,
  dropoutId: MemberId,
  constraints: readonly Constraint[],
  rng: RandomSource,
  options: RepairOptions,
): Result<RepairSuccess, DrawError> {
  const memberCheck = validateMembers(members);
  if (!memberCheck.ok) {
    return memberCheck;
  }

  if (!members.includes(dropoutId)) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_DROPOUT',
        message: `Dropout member ${dropoutId} is not part of this event.`,
        memberId: dropoutId,
      },
    };
  }

  for (const giver of members) {
    if (!currentAssignments.has(giver)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ASSIGNMENTS',
          message: `Current assignments are missing giver ${giver}.`,
        },
      };
    }
  }

  const remaining = members.filter((m) => m !== dropoutId);
  if (remaining.length < 2) {
    return {
      ok: false,
      error: {
        code: 'TOO_FEW_MEMBERS',
        message: 'Fewer than 2 active participants remain after dropout; cannot repair.',
        count: remaining.length,
      },
    };
  }

  const indexById = new Map<MemberId, number>();
  remaining.forEach((id, idx) => indexById.set(id, idx));

  const sId = currentAssignments.get(dropoutId);
  let pId: MemberId | undefined;
  for (const giver of remaining) {
    if (currentAssignments.get(giver) === dropoutId) {
      pId = giver;
      break;
    }
  }

  if (!pId || sId === undefined || !indexById.has(sId)) {
    return {
      ok: false,
      error: {
        code: 'INVALID_ASSIGNMENTS',
        message: 'Current assignments do not form a valid bijection over members.',
      },
    };
  }

  const n = remaining.length;
  const pIdx = indexById.get(pId) ?? -1;
  const sIdx = indexById.get(sId) ?? -1;

  const pairG = new Int32Array(n).fill(-1);
  const pairR = new Int32Array(n).fill(-1);
  for (let g = 0; g < n; g++) {
    const giver = memberAt(remaining, g);
    if (giver === pId) continue;
    const oldReceiver = currentAssignments.get(giver);
    const r = oldReceiver !== undefined ? indexById.get(oldReceiver) : undefined;
    if (r === undefined || (pairR[r] ?? -1) !== -1) {
      return {
        ok: false,
        error: {
          code: 'INVALID_ASSIGNMENTS',
          message: 'Current assignments do not map remaining members validly.',
        },
      };
    }
    pairG[g] = r;
    pairR[r] = g;
  }

  const adj = buildAllowedAdjacency(remaining, constraints, rng);

  // Shortest augmenting path via BFS from unmatched giver pIdx to unmatched receiver sIdx.
  // Works identically when P === S (pIdx === sIdx), because self-loops are excluded from adj.
  const visitedR = new Uint8Array(n);
  const prevGiverForR = new Int32Array(n).fill(-1);
  const queue: number[] = [pIdx];
  let found = false;

  for (let head = 0; head < queue.length && !found; head++) {
    const g = queue[head] ?? pIdx;
    const neighbors = adj[g] ?? [];
    for (const r of neighbors) {
      if (visitedR[r] === 1) continue;
      visitedR[r] = 1;
      prevGiverForR[r] = g;
      if (r === sIdx) {
        found = true;
        break;
      }
      const nextG = pairR[r] ?? -1;
      if (nextG !== -1) {
        queue.push(nextG);
      }
    }
  }

  if (!found) {
    const violation = findHallViolation(remaining, adj, pairG, pairR, options.formatMemberName);
    return {
      ok: false,
      error: {
        code: 'INFEASIBLE',
        message: violation.explanation,
        violation,
      },
    };
  }

  // Augment along the recovered shortest path.
  const minimalPerm = new Int32Array(pairG);
  let curR = sIdx;
  while (curR !== -1) {
    const giver = prevGiverForR[curR] ?? -1;
    const oldR = minimalPerm[giver] ?? -1;
    minimalPerm[giver] = curR;
    curR = oldR;
  }

  const minimalAssignments = permToMap(remaining, minimalPerm);
  const minimalChangedGivers = diffChangedGivers(remaining, currentAssignments, minimalAssignments);
  const minimalChangedCount = minimalChangedGivers.length;

  if (options.privacyLevel === 'FULL_REDRAW') {
    const drawOptions: DrawOptions = {
      avoidMutualPairs: options.avoidMutualPairs,
      swapRounds: options.swapRounds,
      formatMemberName: options.formatMemberName,
    };
    const redrawn: Result<DrawSuccess, DrawError> = drawAssignments(
      remaining,
      constraints,
      rng,
      drawOptions,
    );
    if (!redrawn.ok) {
      return redrawn;
    }
    const changedGivers = diffChangedGivers(
      remaining,
      currentAssignments,
      redrawn.value.assignments,
    );
    return {
      ok: true,
      value: {
        assignments: redrawn.value.assignments,
        privacyLevel: 'FULL_REDRAW',
        changedGivers,
        minimalChangedCount,
        decoySwapsApplied: 0,
        mutualPairCount: redrawn.value.mutualPairCount,
        mutualPairsAvoided: redrawn.value.mutualPairsAvoided,
      },
    };
  }

  if (options.privacyLevel === 'BALANCED') {
    const balancedPerm = new Int32Array(minimalPerm);
    const changedSet = new Set<MemberId>(minimalChangedGivers);
    const uninvolvedIndices = shuffleCopy(
      remaining
        .map((id, idx) => ({ id, idx }))
        .filter((entry) => !changedSet.has(entry.id))
        .map((entry) => entry.idx),
      rng,
    );

    const targetSwaps = options.decoySwapCount ?? 2;
    const usedInDecoy = new Set<number>();
    let decoySwapsApplied = 0;

    for (let i = 0; i < uninvolvedIndices.length && decoySwapsApplied < targetSwaps; i++) {
      const a = uninvolvedIndices[i];
      if (a === undefined || usedInDecoy.has(a)) continue;

      for (let j = i + 1; j < uninvolvedIndices.length; j++) {
        const b = uninvolvedIndices[j];
        if (b === undefined || usedInDecoy.has(b)) continue;

        const ra = balancedPerm[a] ?? -1;
        const rb = balancedPerm[b] ?? -1;
        if (
          isEdgeAllowed(memberAt(remaining, a), memberAt(remaining, rb), constraints) &&
          isEdgeAllowed(memberAt(remaining, b), memberAt(remaining, ra), constraints)
        ) {
          balancedPerm[a] = rb;
          balancedPerm[b] = ra;
          usedInDecoy.add(a);
          usedInDecoy.add(b);
          decoySwapsApplied++;
          break;
        }
      }
    }

    const balancedAssignments = permToMap(remaining, balancedPerm);
    const changedGivers = diffChangedGivers(remaining, currentAssignments, balancedAssignments);
    const mutualPairCount = countMutualPairs(balancedAssignments);
    return {
      ok: true,
      value: {
        assignments: balancedAssignments,
        privacyLevel: 'BALANCED',
        changedGivers,
        minimalChangedCount,
        decoySwapsApplied,
        mutualPairCount,
        mutualPairsAvoided: !options.avoidMutualPairs || mutualPairCount === 0,
      },
    };
  }

  const mutualPairCount = countMutualPairs(minimalAssignments);
  return {
    ok: true,
    value: {
      assignments: minimalAssignments,
      privacyLevel: 'MINIMAL',
      changedGivers: minimalChangedGivers,
      minimalChangedCount,
      decoySwapsApplied: 0,
      mutualPairCount,
      mutualPairsAvoided: !options.avoidMutualPairs || mutualPairCount === 0,
    },
  };
}

function permToMap(members: readonly MemberId[], perm: Int32Array): Map<MemberId, MemberId> {
  const map = new Map<MemberId, MemberId>();
  for (let i = 0; i < members.length; i++) {
    map.set(memberAt(members, i), memberAt(members, perm[i] ?? -1));
  }
  return map;
}

function diffChangedGivers(
  remaining: readonly MemberId[],
  previous: ReadonlyMap<MemberId, MemberId>,
  next: ReadonlyMap<MemberId, MemberId>,
): MemberId[] {
  const changed: MemberId[] = [];
  for (const giver of remaining) {
    if (previous.get(giver) !== next.get(giver)) {
      changed.push(giver);
    }
  }
  return changed;
}

/**
 * Property-based tests (fast-check) verifying draw bijection invariants,
 * brute-force feasibility equivalence, minimal dropout repair optimality, and seed determinism.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ExclusionConstraint,
  SeededRandomSource,
  drawAssignments,
  isEdgeAllowed,
  repairAfterDropout,
  type Constraint,
  type ExclusionPair,
  type MemberId,
} from '../../lib/draw-engine';

/**
 * Exhaustive backtracking oracle on small graphs (n <= 7) that returns the minimum
 * number of changed givers relative to `baseline` (or null if no perfect matching exists).
 */
function bruteForceMinChanges(
  members: readonly MemberId[],
  constraints: readonly Constraint[],
  baseline?: ReadonlyMap<MemberId, MemberId>,
): number | null {
  const n = members.length;
  const used = new Array<boolean>(n).fill(false);
  let best: number | null = null;

  function dfs(index: number, diffCount: number): void {
    if (best !== null && diffCount >= best) {
      return;
    }
    if (index === n) {
      best = diffCount;
      return;
    }
    const giver = members[index];
    if (giver === undefined) return;
    for (let r = 0; r < n; r++) {
      if (used[r]) continue;
      const receiver = members[r];
      if (receiver === undefined) continue;
      if (!isEdgeAllowed(giver, receiver, constraints)) continue;
      used[r] = true;
      const changed = baseline && baseline.get(giver) !== receiver ? 1 : 0;
      dfs(index + 1, diffCount + changed);
      used[r] = false;
    }
  }

  dfs(0, 0);
  return best;
}

const smallGroupArb = fc
  .integer({ min: 2, max: 7 })
  .chain((n) => {
    const members = Array.from({ length: n }, (_, i) => `m${String(i)}`);
    const allPairs: ExclusionPair[] = [];
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const memberA = members[i];
        const memberB = members[j];
        if (memberA !== undefined && memberB !== undefined) {
          allPairs.push({ memberA, memberB });
        }
      }
    }
    return fc.record({
      members: fc.constant(members),
      excludedMask: fc.array(fc.boolean(), {
        minLength: allPairs.length,
        maxLength: allPairs.length,
      }),
      allPairs: fc.constant(allPairs),
      seed: fc.integer({ min: 1, max: 1_000_000 }),
      avoidMutualPairs: fc.boolean(),
    });
  })
  .map(({ members, excludedMask, allPairs, seed, avoidMutualPairs }) => {
    const pairs = allPairs.filter((_, idx) => excludedMask[idx]);
    return {
      members,
      constraints: [new ExclusionConstraint(pairs)],
      seed,
      avoidMutualPairs,
    };
  });

describe('draw-engine property tests', () => {
  it('always produces a valid bijection or matches brute-force INFEASIBLE on small groups', () => {
    fc.assert(
      fc.property(smallGroupArb, ({ members, constraints, seed, avoidMutualPairs }) => {
        const rng = new SeededRandomSource(seed);
        const result = drawAssignments(members, constraints, rng, { avoidMutualPairs });
        const oracleMin = bruteForceMinChanges(members, constraints);

        if (oracleMin === null) {
          expect(result.ok).toBe(false);
          if (!result.ok && result.error.code === 'INFEASIBLE') {
            const { offendingGivers, allowedReceivers } = result.error.violation;
            expect(offendingGivers.length).toBe(allowedReceivers.length + 1);
            const allowedSet = new Set(allowedReceivers);
            for (const g of offendingGivers) {
              for (const r of members) {
                if (isEdgeAllowed(g, r, constraints)) {
                  expect(allowedSet.has(r)).toBe(true);
                }
              }
            }
          }
        } else {
          expect(result.ok).toBe(true);
          if (result.ok) {
            const { assignments } = result.value;
            expect(assignments.size).toBe(members.length);
            const receivers = new Set<MemberId>();
            for (const g of members) {
              const r = assignments.get(g);
              expect(r).toBeDefined();
              if (r !== undefined) {
                expect(r).not.toBe(g);
                expect(isEdgeAllowed(g, r, constraints)).toBe(true);
                receivers.add(r);
              }
            }
            expect(receivers.size).toBe(members.length);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('repairs dropouts validly and MINIMAL matches the brute-force minimum changed assignments', () => {
    fc.assert(
      fc.property(
        smallGroupArb.filter((g) => g.members.length >= 3),
        fc.integer({ min: 0, max: 6 }),
        fc.constantFrom<'MINIMAL' | 'BALANCED' | 'FULL_REDRAW'>(
          'MINIMAL',
          'BALANCED',
          'FULL_REDRAW',
        ),
        ({ members, constraints, seed }, dropoutIdxRaw, privacyLevel) => {
          const initial = drawAssignments(members, constraints, new SeededRandomSource(seed));
          if (!initial.ok) return;

          const dropoutId = members[dropoutIdxRaw % members.length];
          if (dropoutId === undefined) return;
          const remaining = members.filter((m) => m !== dropoutId);
          const oracleMin = bruteForceMinChanges(remaining, constraints, initial.value.assignments);

          const repaired = repairAfterDropout(
            members,
            initial.value.assignments,
            dropoutId,
            constraints,
            new SeededRandomSource(seed + 1),
            { privacyLevel },
          );

          if (oracleMin === null) {
            expect(repaired.ok).toBe(false);
            if (!repaired.ok) {
              expect(repaired.error.code).toBe('INFEASIBLE');
            }
          } else {
            expect(repaired.ok).toBe(true);
            if (repaired.ok) {
              const { assignments, changedGivers, minimalChangedCount } = repaired.value;
              expect(assignments.size).toBe(remaining.length);
              const receivers = new Set<MemberId>();
              for (const g of remaining) {
                const r = assignments.get(g);
                expect(r).toBeDefined();
                if (r !== undefined) {
                  expect(r).not.toBe(g);
                  expect(remaining).toContain(r);
                  expect(isEdgeAllowed(g, r, constraints)).toBe(true);
                  receivers.add(r);
                }
              }
              expect(receivers.size).toBe(remaining.length);

              expect(minimalChangedCount).toBe(oracleMin);
              if (privacyLevel === 'MINIMAL') {
                expect(changedGivers.length).toBe(oracleMin);
              }
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('is deterministic for identical seeds across larger groups', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 4, max: 20 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (n, seed) => {
          const members = Array.from({ length: n }, (_, i) => `user-${String(i)}`);
          const resA = drawAssignments(members, [], new SeededRandomSource(seed));
          const resB = drawAssignments(members, [], new SeededRandomSource(seed));
          expect(resA.ok).toBe(true);
          expect(resB.ok).toBe(true);
          if (resA.ok && resB.ok) {
            expect(Array.from(resA.value.assignments.entries())).toEqual(
              Array.from(resB.value.assignments.entries()),
            );
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});

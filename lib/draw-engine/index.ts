/**
 * Public entry point for the pure Secret Santa draw engine.
 * Combines feasibility checking, Hall-condition violator reporting, near-uniform randomization,
 * and shortest-path dropout repair with zero external runtime dependencies.
 */
import {
  buildAllowedAdjacency,
  findHallViolation,
  findMaximumMatching,
  validateMembers,
} from './matching';
import { randomizeMatching } from './randomize';
import type {
  Constraint,
  DrawError,
  DrawOptions,
  DrawSuccess,
  MemberId,
  RandomSource,
  Result,
} from './types';

export * from './types';
export { ExclusionConstraint, NotLastYearConstraint, isEdgeAllowed } from './constraints';
export type { ExclusionPair } from './constraints';
export { CryptoRandomSource, SeededRandomSource } from './rng';
export { countMutualPairs } from './randomize';
export { repairAfterDropout } from './repair';

/**
 * Checks whether a valid Secret Santa assignment exists and returns a randomized
 * bijection or a typed INFEASIBLE error containing an exact Hall-condition violator.
 */
export function drawAssignments(
  members: readonly MemberId[],
  constraints: readonly Constraint[],
  rng: RandomSource,
  options?: DrawOptions,
): Result<DrawSuccess, DrawError> {
  const memberCheck = validateMembers(members);
  if (!memberCheck.ok) {
    return memberCheck;
  }

  const adj = buildAllowedAdjacency(members, constraints, rng);
  const matching = findMaximumMatching(members.length, adj);

  if (matching.matchedCount < members.length) {
    const violation = findHallViolation(
      members,
      adj,
      matching.pairG,
      matching.pairR,
      options?.formatMemberName,
    );
    return {
      ok: false,
      error: {
        code: 'INFEASIBLE',
        message: violation.explanation,
        violation,
      },
    };
  }

  const randomized = randomizeMatching(members, matching.pairG, constraints, rng, options);
  return {
    ok: true,
    value: randomized,
  };
}

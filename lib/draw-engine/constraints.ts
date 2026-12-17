/**
 * Pluggable Constraint implementations enforcing who may give to whom.
 * Self-assignment is always forbidden by the engine regardless of constraint implementations.
 */
import type { Constraint, MemberId } from './types';

export interface ExclusionPair {
  readonly memberA: MemberId;
  readonly memberB: MemberId;
  readonly symmetric?: boolean;
}

/**
 * Blocks organizer-defined off-limits pairs (symmetric by default so A<->B is forbidden).
 */
export class ExclusionConstraint implements Constraint {
  readonly name = 'ExclusionConstraint';
  private readonly blocked: Set<string>;

  constructor(pairs: readonly ExclusionPair[]) {
    this.blocked = new Set<string>();
    for (const pair of pairs) {
      this.blocked.add(edgeKey(pair.memberA, pair.memberB));
      if (pair.symmetric !== false) {
        this.blocked.add(edgeKey(pair.memberB, pair.memberA));
      }
    }
  }

  allows(giver: MemberId, receiver: MemberId): boolean {
    return !this.blocked.has(edgeKey(giver, receiver));
  }
}

/**
 * Example Open-Closed extension blocking repeat assignments from a previous year
 * without touching any engine internals.
 */
export class NotLastYearConstraint implements Constraint {
  readonly name = 'NotLastYearConstraint';
  private readonly lastYearMatches: ReadonlyMap<MemberId, MemberId>;

  constructor(previousAssignments: ReadonlyMap<MemberId, MemberId>) {
    this.lastYearMatches = new Map(previousAssignments);
  }

  allows(giver: MemberId, receiver: MemberId): boolean {
    return this.lastYearMatches.get(giver) !== receiver;
  }
}

/**
 * Evaluates whether giver -> receiver is permitted by both the no-self-loop invariant
 * and every configured Constraint.
 */
export function isEdgeAllowed(
  giver: MemberId,
  receiver: MemberId,
  constraints: readonly Constraint[],
): boolean {
  if (giver === receiver) {
    return false;
  }
  for (const constraint of constraints) {
    if (!constraint.allows(giver, receiver)) {
      return false;
    }
  }
  return true;
}

function edgeKey(giver: MemberId, receiver: MemberId): string {
  return `${giver}\u0000${receiver}`;
}

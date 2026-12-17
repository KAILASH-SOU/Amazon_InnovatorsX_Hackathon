/**
 * Unit tests for draw feasibility, Hall violator explanations, mutual-pair avoidance,
 * Open-Closed constraints, and all three dropout repair privacy levels.
 */
import { describe, expect, it } from 'vitest';
import {
  ExclusionConstraint,
  NotLastYearConstraint,
  SeededRandomSource,
  countMutualPairs,
  drawAssignments,
  isEdgeAllowed,
  repairAfterDropout,
  type Constraint,
  type MemberId,
} from '../../lib/draw-engine';

function assertValidBijection(
  members: readonly MemberId[],
  assignments: ReadonlyMap<MemberId, MemberId>,
  constraints: readonly Constraint[],
): void {
  expect(assignments.size).toBe(members.length);
  const receivers = new Set<MemberId>();
  for (const giver of members) {
    const receiver = assignments.get(giver);
    expect(receiver).toBeDefined();
    if (receiver === undefined) {
      throw new Error(`Missing receiver for ${giver}`);
    }
    expect(receiver).not.toBe(giver);
    expect(members).toContain(receiver);
    expect(isEdgeAllowed(giver, receiver, constraints)).toBe(true);
    receivers.add(receiver);
  }
  expect(receivers.size).toBe(members.length);
}

describe('drawAssignments', () => {
  it('returns TOO_FEW_MEMBERS when fewer than 2 members exist', () => {
    const rng = new SeededRandomSource(42);
    const res0 = drawAssignments([], [], rng);
    const res1 = drawAssignments(['alice'], [], rng);
    expect(res0.ok).toBe(false);
    expect(res1.ok).toBe(false);
    if (!res0.ok) expect(res0.error.code).toBe('TOO_FEW_MEMBERS');
    if (!res1.ok) expect(res1.error.code).toBe('TOO_FEW_MEMBERS');
  });

  it('returns DUPLICATE_MEMBER when member IDs are repeated', () => {
    const rng = new SeededRandomSource(42);
    const res = drawAssignments(['alice', 'bob', 'alice'], [], rng);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('DUPLICATE_MEMBER');
    }
  });

  it('draws a valid bijection respecting symmetric exclusions', () => {
    const members = ['alice', 'bob', 'carol', 'dave', 'eve', 'frank'];
    const exclusions = new ExclusionConstraint([
      { memberA: 'alice', memberB: 'bob' },
      { memberA: 'carol', memberB: 'dave' },
    ]);
    const rng = new SeededRandomSource(12345);
    const result = drawAssignments(members, [exclusions], rng);

    expect(result.ok).toBe(true);
    if (result.ok) {
      assertValidBijection(members, result.value.assignments, [exclusions]);
    }
  });

  it('returns INFEASIBLE with an exact Hall-condition violator S where |N(S)| = |S| - 1', () => {
    // 5 people: Alice, Bob, Carol cannot give to each other, so they can only give to Dave or Eve (3 -> 2).
    const members = ['alice', 'bob', 'carol', 'dave', 'eve'];
    const exclusions = new ExclusionConstraint([
      { memberA: 'alice', memberB: 'bob' },
      { memberA: 'alice', memberB: 'carol' },
      { memberA: 'bob', memberB: 'carol' },
    ]);
    const rng = new SeededRandomSource(7);
    const result = drawAssignments(members, [exclusions], rng);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('INFEASIBLE');
      if (result.error.code === 'INFEASIBLE') {
        const { offendingGivers, allowedReceivers, explanation } = result.error.violation;
        expect(offendingGivers.length).toBe(3);
        expect(allowedReceivers.length).toBe(2);
        expect(new Set(offendingGivers)).toEqual(new Set(['alice', 'bob', 'carol']));
        expect(new Set(allowedReceivers)).toEqual(new Set(['dave', 'eve']));
        expect(explanation).toContain('these 3 people');
        expect(explanation).toContain('these 2 people');
      }
    }
  });

  it('supports NotLastYearConstraint via OCP without modifying engine code', () => {
    const members = ['alice', 'bob', 'carol', 'dave'];
    const lastYear = new Map<MemberId, MemberId>([
      ['alice', 'bob'],
      ['bob', 'carol'],
      ['carol', 'dave'],
      ['dave', 'alice'],
    ]);
    const constraints = [new NotLastYearConstraint(lastYear)];
    const rng = new SeededRandomSource(99);
    const result = drawAssignments(members, constraints, rng);

    expect(result.ok).toBe(true);
    if (result.ok) {
      assertValidBijection(members, result.value.assignments, constraints);
      for (const [giver, prevReceiver] of lastYear.entries()) {
        expect(result.value.assignments.get(giver)).not.toBe(prevReceiver);
      }
    }
  });

  it('avoids mutual pairs when possible', () => {
    const members = ['a', 'b', 'c', 'd', 'e', 'f'];
    const rng = new SeededRandomSource(101);
    const result = drawAssignments(members, [], rng, { avoidMutualPairs: true });

    expect(result.ok).toBe(true);
    if (result.ok) {
      assertValidBijection(members, result.value.assignments, []);
      expect(result.value.mutualPairCount).toBe(0);
      expect(result.value.mutualPairsAvoided).toBe(true);
      expect(countMutualPairs(result.value.assignments)).toBe(0);
    }
  });

  it('falls back and flags when mutual pairs cannot be avoided (2-person exchange)', () => {
    const members = ['alice', 'bob'];
    const rng = new SeededRandomSource(5);
    const result = drawAssignments(members, [], rng, { avoidMutualPairs: true });

    expect(result.ok).toBe(true);
    if (result.ok) {
      assertValidBijection(members, result.value.assignments, []);
      expect(result.value.mutualPairCount).toBe(1);
      expect(result.value.mutualPairsAvoided).toBe(false);
    }
  });

  it('produces identical results for identical seeds', () => {
    const members = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const exclusions = new ExclusionConstraint([{ memberA: 'a', memberB: 'b' }]);
    const first = drawAssignments(members, [exclusions], new SeededRandomSource(2026));
    const second = drawAssignments(members, [exclusions], new SeededRandomSource(2026));

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(Array.from(first.value.assignments.entries())).toEqual(
        Array.from(second.value.assignments.entries()),
      );
    }
  });
});

describe('repairAfterDropout', () => {
  it('repairs with 1 assignment change when P -> S is allowed under MINIMAL', () => {
    const members = ['alice', 'bob', 'carol', 'dave'];
    // Cycle: alice -> bob -> carol -> dave -> alice
    const initial = new Map<MemberId, MemberId>([
      ['alice', 'bob'],
      ['bob', 'carol'],
      ['carol', 'dave'],
      ['dave', 'alice'],
    ]);
    // Bob leaves: P = alice, S = carol. alice -> carol is allowed!
    const repaired = repairAfterDropout(members, initial, 'bob', [], new SeededRandomSource(1), {
      privacyLevel: 'MINIMAL',
    });

    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const remaining = ['alice', 'carol', 'dave'];
      assertValidBijection(remaining, repaired.value.assignments, []);
      expect(repaired.value.minimalChangedCount).toBe(1);
      expect(repaired.value.changedGivers).toEqual(['alice']);
      expect(repaired.value.assignments.get('alice')).toBe('carol');
    }
  });

  it('repairs with 2 assignment changes when P -> S is excluded under MINIMAL', () => {
    const members = ['alice', 'bob', 'carol', 'dave', 'eve'];
    const initial = new Map<MemberId, MemberId>([
      ['alice', 'bob'],
      ['bob', 'carol'],
      ['carol', 'dave'],
      ['dave', 'eve'],
      ['eve', 'alice'],
    ]);
    const exclusions = new ExclusionConstraint([{ memberA: 'alice', memberB: 'carol' }]);
    // Bob leaves: P = alice, S = carol, but alice <-> carol is excluded!
    // Shortest augmenting path has length 3 (2 givers change, e.g., alice -> dave, carol -> carol? No: dave -> carol, or carol -> carol invalid -> alice -> dave, carol ->? Wait: carol->dave->eve->alice, so alice->dave, carol->... wait: dave->eve, so alice->dave and carol->? No: alice->eve, dave->carol!).
    const repaired = repairAfterDropout(
      members,
      initial,
      'bob',
      [exclusions],
      new SeededRandomSource(1),
      { privacyLevel: 'MINIMAL' },
    );

    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const remaining = ['alice', 'carol', 'dave', 'eve'];
      assertValidBijection(remaining, repaired.value.assignments, [exclusions]);
      expect(repaired.value.minimalChangedCount).toBe(2);
      expect(repaired.value.changedGivers).toHaveLength(2);
    }
  });

  it('handles P === S when dropout is part of a mutual pair', () => {
    const members = ['alice', 'bob', 'carol', 'dave'];
    // Mutual pair alice <-> bob, carol <-> dave
    const initial = new Map<MemberId, MemberId>([
      ['alice', 'bob'],
      ['bob', 'alice'],
      ['carol', 'dave'],
      ['dave', 'carol'],
    ]);
    const repaired = repairAfterDropout(members, initial, 'bob', [], new SeededRandomSource(3), {
      privacyLevel: 'MINIMAL',
    });

    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const remaining = ['alice', 'carol', 'dave'];
      assertValidBijection(remaining, repaired.value.assignments, []);
      expect(repaired.value.minimalChangedCount).toBe(2);
      expect(repaired.value.changedGivers).toHaveLength(2);
    }
  });

  it('applies decoy swaps in BALANCED mode when uninvolved members allow them', () => {
    const members = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const initial = new Map<MemberId, MemberId>([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e'],
      ['e', 'f'],
      ['f', 'g'],
      ['g', 'a'],
    ]);
    const repaired = repairAfterDropout(members, initial, 'b', [], new SeededRandomSource(42), {
      privacyLevel: 'BALANCED',
      decoySwapCount: 1,
    });

    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const remaining = ['a', 'c', 'd', 'e', 'f', 'g'];
      assertValidBijection(remaining, repaired.value.assignments, []);
      expect(repaired.value.minimalChangedCount).toBe(1);
      expect(repaired.value.decoySwapsApplied).toBeGreaterThanOrEqual(1);
      expect(repaired.value.changedGivers.length).toBeGreaterThan(1);
    }
  });

  it('supports FULL_REDRAW privacy level', () => {
    const members = ['a', 'b', 'c', 'd', 'e', 'f'];
    const initial = new Map<MemberId, MemberId>([
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e'],
      ['e', 'f'],
      ['f', 'a'],
    ]);
    const repaired = repairAfterDropout(members, initial, 'b', [], new SeededRandomSource(123), {
      privacyLevel: 'FULL_REDRAW',
    });

    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const remaining = ['a', 'c', 'd', 'e', 'f'];
      assertValidBijection(remaining, repaired.value.assignments, []);
      expect(repaired.value.privacyLevel).toBe('FULL_REDRAW');
    }
  });

  it('returns INFEASIBLE with explanation if remaining group has no valid draw', () => {
    // 4 members where alice, bob can only give to dave (since carol was excluded from them, and bob/alice excluded from each other)
    // Before dropout: alice->carol, bob->dave, carol->alice, dave->bob.
    // Wait: if carol leaves, alice and bob can only give to dave -> 2 givers to 1 receiver!
    const members = ['alice', 'bob', 'carol', 'dave'];
    const exclusions = new ExclusionConstraint([
      { memberA: 'alice', memberB: 'bob' },
      { memberA: 'alice', memberB: 'dave' },
      { memberA: 'bob', memberB: 'carol' },
    ]);
    // Valid draw with all 4: alice->carol, bob->dave, carol->bob, dave->alice
    const initial = new Map<MemberId, MemberId>([
      ['alice', 'carol'],
      ['bob', 'dave'],
      ['carol', 'bob'],
      ['dave', 'alice'],
    ]);
    // If carol leaves: alice can give to nobody!
    const repaired = repairAfterDropout(
      members,
      initial,
      'carol',
      [exclusions],
      new SeededRandomSource(1),
      { privacyLevel: 'MINIMAL' },
    );

    expect(repaired.ok).toBe(false);
    if (!repaired.ok) {
      expect(repaired.error.code).toBe('INFEASIBLE');
    }
  });
});

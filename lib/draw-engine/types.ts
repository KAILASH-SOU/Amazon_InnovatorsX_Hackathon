/**
 * Core domain types for the pure Secret Santa bipartite matching and dropout repair engine.
 * Zero AWS or DOM imports so this module runs identically in Lambdas, tests, and the browser.
 */

export type MemberId = string;

/**
 * Open-Closed constraint contract: new rules (exclusions, last-year matches, etc.)
 * plug into the engine without modifying matching or repair logic.
 */
export interface Constraint {
  readonly name: string;
  allows(giver: MemberId, receiver: MemberId): boolean;
}

/**
 * Injected source of randomness so production uses Web/Node CSPRNG and tests use deterministic seeds.
 */
export interface RandomSource {
  /** Returns an integer uniformly distributed in [0, maxExclusive). */
  nextInt(maxExclusive: number): number;
}

export type PrivacyLevel = 'MINIMAL' | 'BALANCED' | 'FULL_REDRAW';

export type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export interface HallViolation {
  readonly offendingGivers: readonly MemberId[];
  readonly allowedReceivers: readonly MemberId[];
  readonly explanation: string;
}

export type DrawError =
  | { readonly code: 'TOO_FEW_MEMBERS'; readonly message: string; readonly count: number }
  | { readonly code: 'DUPLICATE_MEMBER'; readonly message: string; readonly memberId: MemberId }
  | { readonly code: 'UNKNOWN_DROPOUT'; readonly message: string; readonly memberId: MemberId }
  | { readonly code: 'INVALID_ASSIGNMENTS'; readonly message: string }
  | { readonly code: 'INFEASIBLE'; readonly message: string; readonly violation: HallViolation };

export interface DrawOptions {
  readonly avoidMutualPairs?: boolean;
  readonly swapRounds?: number;
  readonly formatMemberName?: (id: MemberId) => string;
}

export interface DrawSuccess {
  readonly assignments: ReadonlyMap<MemberId, MemberId>;
  readonly mutualPairCount: number;
  readonly mutualPairsAvoided: boolean;
}

export interface RepairOptions extends DrawOptions {
  readonly privacyLevel: PrivacyLevel;
  readonly decoySwapCount?: number;
}

export interface RepairSuccess {
  readonly assignments: ReadonlyMap<MemberId, MemberId>;
  readonly privacyLevel: PrivacyLevel;
  readonly changedGivers: readonly MemberId[];
  readonly minimalChangedCount: number;
  readonly decoySwapsApplied: number;
  readonly mutualPairCount: number;
  readonly mutualPairsAvoided: boolean;
}

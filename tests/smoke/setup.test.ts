/**
 * Baseline test verifying the Vitest harness runs cleanly in Phase 2 before draw-engine tests are added.
 */
import { describe, expect, it } from 'vitest';

describe('workspace setup', () => {
  it('runs Vitest with strict TypeScript', () => {
    expect(1 + 1).toBe(2);
  });
});

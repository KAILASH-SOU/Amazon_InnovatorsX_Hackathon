/**
 * End-to-end service layer tests for create -> join -> exclusions -> draw -> private reveal
 * using in-memory port fakes and deterministic RNG.
 */
import { describe, expect, it } from 'vitest';
import { SeededRandomSource } from '../../lib/draw-engine';
import { createInMemoryAdapters } from '../../amplify/functions/_shared/adapters/inMemoryAdapters';
import { InMemoryLogSink, StructuredLogger } from '../../amplify/functions/_shared/logger';
import { DrawService } from '../../amplify/functions/_shared/services/drawService';
import { EventService } from '../../amplify/functions/_shared/services/eventService';
import { ExclusionService } from '../../amplify/functions/_shared/services/exclusionService';
import { JoinService } from '../../amplify/functions/_shared/services/joinService';
import { RevealService } from '../../amplify/functions/_shared/services/revealService';
import { DomainError } from '../../amplify/functions/_shared/errors';

function createTestRig(startMs = Date.parse('2026-12-01T12:00:00Z')) {
  let nowMs = startMs;
  const clock = { now: () => new Date(nowMs) };
  const advanceMs = (ms: number) => {
    nowMs += ms;
  };
  let idCounter = 0;
  const ids = {
    newId: () => `id-${String(++idCounter)}`,
    newInviteCode: () => `CODE${String(++idCounter).padStart(6, '0')}`,
    newSalt: () => `salt-${String(++idCounter)}`,
  };
  const sink = new InMemoryLogSink();
  const logger = new StructuredLogger(sink, () => clock.now());
  const ports = createInMemoryAdapters(clock);

  return {
    ports,
    clock,
    advanceMs,
    ids,
    sink,
    eventService: new EventService(ports.eventStore, ports.memberStore, ids, clock, logger),
    joinService: new JoinService(
      ports.eventStore,
      ports.memberStore,
      ports.rateLimiter,
      clock,
      logger,
    ),
    exclusionService: new ExclusionService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      clock,
      logger,
    ),
    drawService: new DrawService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      ports.rateLimiter,
      new SeededRandomSource(42),
      clock,
      logger,
    ),
    revealService: new RevealService(
      ports.eventStore,
      ports.memberStore,
      ports.assignmentStore,
      ports.wishlistStore,
      clock,
      logger,
    ),
  };
}

describe('vertical slice services', () => {
  it('runs create -> join -> exclusions -> infeasible explain -> draw -> private reveal', async () => {
    const rig = createTestRig();

    const created = await rig.eventService.createEvent('org-1', {
      name: 'Friends Xmas',
      budgetAmount: 40,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'BALANCED',
      avoidMutualPairs: true,
      displayName: 'Alice',
    });

    await rig.joinService.joinEvent('user-2', {
      inviteCode: created.inviteCode,
      displayName: 'Bob',
    });
    await rig.joinService.joinEvent('user-3', {
      inviteCode: created.inviteCode,
      displayName: 'Carol',
    });
    await rig.joinService.joinEvent('user-4', {
      inviteCode: created.inviteCode,
      displayName: 'Dave',
    });

    // Non-organizer cannot add exclusions or trigger draw
    await expect(
      rig.exclusionService.addRule('user-2', {
        eventId: created.eventId,
        memberA: 'org-1',
        memberB: 'user-2',
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await expect(
      rig.drawService.drawEvent('user-2', { eventId: created.eventId }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // Add exclusions making Alice, Bob, Carol unable to give to each other -> 3 people -> 1 person (Dave)
    const r1 = await rig.exclusionService.addRule('org-1', {
      eventId: created.eventId,
      memberA: 'org-1',
      memberB: 'user-2',
    });
    await rig.exclusionService.addRule('org-1', {
      eventId: created.eventId,
      memberA: 'org-1',
      memberB: 'user-3',
    });
    await rig.exclusionService.addRule('org-1', {
      eventId: created.eventId,
      memberA: 'user-2',
      memberB: 'user-3',
    });

    const infeasibleOutcome = await rig.drawService.drawEvent('org-1', {
      eventId: created.eventId,
    });
    expect(infeasibleOutcome.ok).toBe(false);
    if (!infeasibleOutcome.ok) {
      expect(infeasibleOutcome.explanation).toContain('Draw impossible');
    }

    // Remove one rule so draw succeeds
    await rig.exclusionService.removeRule('org-1', {
      eventId: created.eventId,
      ruleKey: r1.ruleKey,
    });

    const drawOutcome = await rig.drawService.drawEvent('org-1', { eventId: created.eventId });
    // With Alice<->Carol and Bob<->Carol excluded, Carol can only pair with Dave, forcing one mutual pair.
    expect(drawOutcome).toEqual({
      ok: true,
      infeasible: false,
      drawnCount: 4,
      mutualPairsAvoided: false,
    });

    // Single-use draw lock: second draw must fail with CONFLICT
    await expect(
      rig.drawService.drawEvent('org-1', { eventId: created.eventId }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // Add wishlists including an unsafe javascript: URL to verify sanitization
    for (const sub of ['org-1', 'user-2', 'user-3', 'user-4']) {
      await rig.ports.wishlistStore.putWishlist({
        eventId: created.eventId,
        ownerSub: sub,
        items: [
          { title: `Gift for ${sub}`, url: 'https://example.com/item', approxPrice: 25 },
          { title: 'Malicious link', url: 'javascript:alert(1)' },
        ],
        shippingNote: `123 Main St for ${sub}`,
        updatedAt: '2026-12-01T12:00:00Z',
      });
    }

    // Each participant reveals ONLY their own giftee and sanitized wishlist
    const drawnTargets = new Set<string>();
    for (const sub of ['org-1', 'user-2', 'user-3', 'user-4']) {
      const myAssign = await rig.revealService.getMyAssignment(sub, { eventId: created.eventId });
      expect(myAssign.drawn).toBe(true);
      expect(myAssign.receiverSub).toBeDefined();
      expect(myAssign.receiverSub).not.toBe(sub);
      if (myAssign.receiverSub) drawnTargets.add(myAssign.receiverSub);

      const wishlist = await rig.revealService.getGifteeWishlist(sub, {
        eventId: created.eventId,
      });
      expect(wishlist.items[0]?.url).toBe('https://example.com/item');
      expect(wishlist.items[1]?.url).toBeUndefined();
      expect(wishlist.shippingNote).toContain(myAssign.receiverSub ?? '');
    }
    expect(drawnTargets.size).toBe(4);
  });

  it('rejects expired invites and enforces the 50-participant cap', async () => {
    const rig = createTestRig();
    const created = await rig.eventService.createEvent('org-1', {
      name: 'Big Exchange',
      budgetAmount: 25,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'MINIMAL',
      avoidMutualPairs: false,
      displayName: 'Host',
    });

    // Advance past 7-day invite expiry
    rig.advanceMs(169 * 3600 * 1000);
    await expect(
      rig.joinService.joinEvent('late-user', {
        inviteCode: created.inviteCode,
        displayName: 'Late',
      }),
    ).rejects.toBeInstanceOf(DomainError);

    // Fresh event at cap 50
    const rig2 = createTestRig();
    const created2 = await rig2.eventService.createEvent('org-1', {
      name: 'Cap Test',
      budgetAmount: 25,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'MINIMAL',
      avoidMutualPairs: false,
      displayName: 'Host',
    });
    for (let i = 2; i <= 50; i++) {
      await rig2.joinService.joinEvent(`u-${String(i)}`, {
        inviteCode: created2.inviteCode,
        displayName: `User ${String(i)}`,
      });
    }
    await expect(
      rig2.joinService.joinEvent('u-51', {
        inviteCode: created2.inviteCode,
        displayName: 'Overflow',
      }),
    ).rejects.toMatchObject({ code: 'GROUP_FULL' });
  });
});

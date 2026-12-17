/**
 * Adapter port contract tests verifying Liskov Substitution across store implementations.
 */
import { describe, expect, it } from 'vitest';
import { createInMemoryAdapters } from '../../amplify/functions/_shared/adapters/inMemoryAdapters';

describe('store port contract', () => {
  it('enforces single-use conditional transition in commitInitialDraw', async () => {
    const ports = createInMemoryAdapters();
    const now = '2026-12-01T00:00:00.000Z';

    await ports.eventStore.createWithOrganizer(
      {
        id: 'ev-1',
        name: 'Contract Test',
        organizerSub: 'u1',
        budgetAmount: 20,
        currency: 'USD',
        exchangeDate: '2026-12-25',
        status: 'OPEN',
        inviteCode: 'INVITE1234',
        inviteExpiresAt: '2026-12-30T00:00:00.000Z',
        defaultPrivacyLevel: 'BALANCED',
        avoidMutualPairs: true,
        memberSubs: ['u1', 'u2'],
        createdAt: now,
        updatedAt: now,
      },
      {
        eventId: 'ev-1',
        userSub: 'u1',
        displayName: 'One',
        status: 'ACTIVE',
        giftSent: false,
        createdAt: now,
        updatedAt: now,
      },
    );

    await ports.eventStore.addMemberToEvent('ev-1', {
      eventId: 'ev-1',
      userSub: 'u2',
      displayName: 'Two',
      status: 'ACTIVE',
      giftSent: false,
      createdAt: now,
      updatedAt: now,
    });

    await ports.eventStore.commitInitialDraw({
      eventId: 'ev-1',
      assignments: [
        { eventId: 'ev-1', giverSub: 'u1', receiverSub: 'u2', updatedAt: now },
        { eventId: 'ev-1', giverSub: 'u2', receiverSub: 'u1', updatedAt: now },
      ],
      updatedAt: now,
    });

    await expect(
      ports.eventStore.commitInitialDraw({
        eventId: 'ev-1',
        assignments: [
          { eventId: 'ev-1', giverSub: 'u1', receiverSub: 'u2', updatedAt: now },
          { eventId: 'ev-1', giverSub: 'u2', receiverSub: 'u1', updatedAt: now },
        ],
        updatedAt: now,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const a1 = await ports.assignmentStore.getForGiver('ev-1', 'u1');
    expect(a1?.receiverSub).toBe('u2');
  });

  it('enforces rate-limiter window cap', async () => {
    let nowMs = 1_700_000_000_000;
    const ports = createInMemoryAdapters({ now: () => new Date(nowMs) });

    expect(await ports.rateLimiter.checkAndConsume('k1', 2, 60)).toBe(true);
    expect(await ports.rateLimiter.checkAndConsume('k1', 2, 60)).toBe(true);
    expect(await ports.rateLimiter.checkAndConsume('k1', 2, 60)).toBe(false);

    nowMs += 61_000;
    expect(await ports.rateLimiter.checkAndConsume('k1', 2, 60)).toBe(true);
  });
});

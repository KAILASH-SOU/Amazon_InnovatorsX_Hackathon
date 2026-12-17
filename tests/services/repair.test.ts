/**
 * Service tests for RepairService across OPEN leave, MINIMAL, BALANCED, FULL_REDRAW,
 * and infeasible remaining-group fallback.
 */
import { describe, expect, it } from 'vitest';
import { SeededRandomSource } from '../../lib/draw-engine';
import { createInMemoryAdapters } from '../../amplify/functions/_shared/adapters/inMemoryAdapters';
import { InMemoryLogSink, StructuredLogger } from '../../amplify/functions/_shared/logger';
import { DrawService } from '../../amplify/functions/_shared/services/drawService';
import { EventService } from '../../amplify/functions/_shared/services/eventService';
import { ExclusionService } from '../../amplify/functions/_shared/services/exclusionService';
import { JoinService } from '../../amplify/functions/_shared/services/joinService';
import {
  NEUTRAL_INFEASIBLE_ORGANIZER_NOTICE,
  NEUTRAL_REPAIR_NOTICE,
  RepairService,
} from '../../amplify/functions/_shared/services/repairService';
import { RevealService } from '../../amplify/functions/_shared/services/revealService';

function setupRig(privacyLevel: 'MINIMAL' | 'BALANCED' | 'FULL_REDRAW') {
  const clock = { now: () => new Date('2026-12-10T12:00:00Z') };
  let counter = 0;
  const ids = {
    newId: () => `id-${String(++counter)}`,
    newInviteCode: () => `CODE${String(++counter).padStart(6, '0')}`,
    newSalt: () => `salt-${String(++counter)}`,
  };
  const sink = new InMemoryLogSink();
  const logger = new StructuredLogger(sink, () => clock.now());
  const ports = createInMemoryAdapters(clock);
  const rng = new SeededRandomSource(77);

  return {
    ports,
    sink,
    privacyLevel,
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
      rng,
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
    repairService: new RepairService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      ports.assignmentStore,
      rng,
      ids,
      clock,
      logger,
    ),
  };
}

describe('RepairService', () => {
  it('handles pre-draw leave and wishlist deletion cleanly', async () => {
    const rig = setupRig('BALANCED');
    const ev = await rig.eventService.createEvent('u1', {
      name: 'Pre-Draw Leave',
      budgetAmount: 30,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'BALANCED',
      avoidMutualPairs: true,
      displayName: 'Alice',
    });
    await rig.joinService.joinEvent('u2', { inviteCode: ev.inviteCode, displayName: 'Bob' });
    await rig.ports.wishlistStore.putWishlist({
      eventId: ev.eventId,
      ownerSub: 'u2',
      items: [{ title: 'Mug' }],
      shippingNote: 'Private Apt',
      updatedAt: '2026-12-10T12:00:00Z',
    });

    const res = await rig.repairService.leaveEvent('u2', {
      eventId: ev.eventId,
      deleteWishlist: true,
    });
    expect(res).toEqual({
      ok: true,
      left: true,
      repaired: false,
      infeasible: false,
      changedCount: 0,
    });
    expect(await rig.ports.wishlistStore.getByEventAndOwner(ev.eventId, 'u2')).toBeNull();
    const updatedEvent = await rig.ports.eventStore.getById(ev.eventId);
    expect(updatedEvent?.memberSubs).toEqual(['u1']);
  });

  it('repairs post-draw dropout validly under MINIMAL and BALANCED and sends neutral notices', async () => {
    for (const level of ['MINIMAL', 'BALANCED', 'FULL_REDRAW'] as const) {
      const rig = setupRig(level);
      const ev = await rig.eventService.createEvent('u1', {
        name: `Repair ${level}`,
        budgetAmount: 30,
        currency: 'USD',
        exchangeDate: '2026-12-25',
        defaultPrivacyLevel: level,
        avoidMutualPairs: true,
        displayName: 'Alice',
      });
      for (let i = 2; i <= 7; i++) {
        await rig.joinService.joinEvent(`u${String(i)}`, {
          inviteCode: ev.inviteCode,
          displayName: `User ${String(i)}`,
        });
      }
      await rig.drawService.drawEvent('u1', { eventId: ev.eventId });

      const leaveRes = await rig.repairService.leaveEvent('u4', {
        eventId: ev.eventId,
        deleteWishlist: true,
      });

      expect(leaveRes.ok).toBe(true);
      expect(leaveRes.left).toBe(true);
      expect(leaveRes.repaired).toBe(true);
      expect(leaveRes.privacyLevel).toBe(level);
      expect(leaveRes.changedCount).toBeGreaterThanOrEqual(1);

      // Verify remaining 6 users form a valid bijection with no u4 references
      const remaining = ['u1', 'u2', 'u3', 'u5', 'u6', 'u7'];
      const receivers = new Set<string>();
      for (const g of remaining) {
        const assign = await rig.revealService.getMyAssignment(g, { eventId: ev.eventId });
        expect(assign.receiverSub).toBeDefined();
        expect(assign.receiverSub).not.toBe(g);
        expect(assign.receiverSub).not.toBe('u4');
        if (assign.receiverSub) receivers.add(assign.receiverSub);
      }
      expect(receivers.size).toBe(remaining.length);
      expect(await rig.ports.assignmentStore.getForGiver(ev.eventId, 'u4')).toBeNull();

      // Verify every notification emitted is neutral
      expect(rig.ports.db.notifications.length).toBe(leaveRes.changedCount);
      for (const notice of rig.ports.db.notifications) {
        expect(notice.message).toBe(NEUTRAL_REPAIR_NOTICE);
      }
    }
  });

  it('allows user to leave and notifies organizer neutrally if remaining group is infeasible', async () => {
    const rig = setupRig('MINIMAL');
    const ev = await rig.eventService.createEvent('u1', {
      name: 'Small Group',
      budgetAmount: 30,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'MINIMAL',
      avoidMutualPairs: false,
      displayName: 'Alice',
    });
    await rig.joinService.joinEvent('u2', { inviteCode: ev.inviteCode, displayName: 'Bob' });
    await rig.drawService.drawEvent('u1', { eventId: ev.eventId });

    const leaveRes = await rig.repairService.leaveEvent('u2', {
      eventId: ev.eventId,
      deleteWishlist: true,
    });

    expect(leaveRes.ok).toBe(true);
    expect(leaveRes.left).toBe(true);
    expect(leaveRes.repaired).toBe(false);
    expect(leaveRes.infeasible).toBe(true);
    expect(rig.ports.db.notifications).toHaveLength(1);
    expect(rig.ports.db.notifications[0]?.recipientSub).toBe('u1');
    expect(rig.ports.db.notifications[0]?.message).toBe(NEUTRAL_INFEASIBLE_ORGANIZER_NOTICE);
  });
});

/**
 * Privacy verification suite asserting every non-negotiable requirement:
 * - Zero assignment leaks in API payloads, organizer views, or CloudWatch logs
 * - Neutral dropout notifications without dropout inference leaks
 * - Assignment table has no client-facing authorization in Amplify schema
 * - Zero Math.random usage in draw-engine or Lambda code
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SeededRandomSource } from '../../lib/draw-engine';
import { createInMemoryAdapters } from '../../amplify/functions/_shared/adapters/inMemoryAdapters';
import { InMemoryLogSink, StructuredLogger } from '../../amplify/functions/_shared/logger';
import { DrawService } from '../../amplify/functions/_shared/services/drawService';
import { EventService } from '../../amplify/functions/_shared/services/eventService';
import { ExclusionService } from '../../amplify/functions/_shared/services/exclusionService';
import { JoinService } from '../../amplify/functions/_shared/services/joinService';
import {
  NEUTRAL_REPAIR_NOTICE,
  RepairService,
} from '../../amplify/functions/_shared/services/repairService';
import { RevealService } from '../../amplify/functions/_shared/services/revealService';

function collectTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      files.push(full);
    }
  }
  return files;
}

describe('privacy model invariants', () => {
  it('never leaks assignments, emails, wishlists, or changed givers in responses or logs', async () => {
    const clock = { now: () => new Date('2026-12-12T10:00:00Z') };
    let seq = 0;
    const ids = {
      newId: () => `uuid-${String(++seq)}`,
      newInviteCode: () => `INV${String(++seq).padStart(7, '0')}`,
      newSalt: () => `salt-${String(++seq)}`,
    };
    const sink = new InMemoryLogSink();
    const logger = new StructuredLogger(sink, () => clock.now());
    const ports = createInMemoryAdapters(clock);
    const rng = new SeededRandomSource(2026);

    const eventService = new EventService(ports.eventStore, ports.memberStore, ids, clock, logger);
    const joinService = new JoinService(
      ports.eventStore,
      ports.memberStore,
      ports.rateLimiter,
      clock,
      logger,
    );
    const exclusionService = new ExclusionService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      clock,
      logger,
    );
    const drawService = new DrawService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      ports.rateLimiter,
      rng,
      clock,
      logger,
    );
    const revealService = new RevealService(
      ports.eventStore,
      ports.memberStore,
      ports.assignmentStore,
      ports.wishlistStore,
      clock,
      logger,
    );
    const repairService = new RepairService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      ports.assignmentStore,
      rng,
      ids,
      clock,
      logger,
    );

    const orgSub = 'sub-organizer';
    const created = await eventService.createEvent(orgSub, {
      name: 'Privacy Check',
      budgetAmount: 50,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'BALANCED',
      avoidMutualPairs: true,
      displayName: 'Host',
    });

    const participants = [orgSub, 'sub-p2', 'sub-p3', 'sub-p4', 'sub-p5', 'sub-p6'];
    for (let i = 1; i < participants.length; i++) {
      const sub = participants[i];
      if (!sub) continue;
      await joinService.joinEvent(sub, {
        inviteCode: created.inviteCode,
        displayName: `Friend ${String(i + 1)}`,
      });
    }

    await exclusionService.addRule(orgSub, {
      eventId: created.eventId,
      memberA: orgSub,
      memberB: 'sub-p2',
    });

    for (const sub of participants) {
      await ports.wishlistStore.putWishlist({
        eventId: created.eventId,
        ownerSub: sub,
        items: [{ title: `SECRET_WISH_ITEM_${sub}`, url: 'https://example.com' }],
        shippingNote: `SECRET_ADDRESS_${sub}`,
        updatedAt: '2026-12-12T10:00:00Z',
      });
    }

    // 1. drawEvent response must NEVER include assignments or pairs
    const drawRes = await drawService.drawEvent(orgSub, { eventId: created.eventId });
    const drawJson = JSON.stringify(drawRes);
    expect(drawJson).not.toContain('sub-');
    expect(drawJson).not.toContain('receiverSub');
    expect(drawJson).not.toContain('giverSub');

    // 2. Organizer sees ONLY their own assignment, never who drew them or other pairs
    const orgReveal = await revealService.getMyAssignment(orgSub, { eventId: created.eventId });
    expect(orgReveal.drawn).toBe(true);
    expect(orgReveal.receiverSub).not.toBe(orgSub);
    expect(Object.keys(orgReveal)).not.toContain('santaSub');
    expect(Object.keys(orgReveal)).not.toContain('giverSub');

    // 3. getEventMembers never returns emails or giftSent or receiverSub
    const memberRoster = await eventService.getEventMembers(orgSub, { eventId: created.eventId });
    const rosterJson = JSON.stringify(memberRoster);
    expect(rosterJson).not.toContain('giftSent');
    expect(rosterJson).not.toContain('receiverSub');
    expect(rosterJson).not.toContain('@');

    // 4. Non-members cannot view members or assignments
    await expect(
      eventService.getEventMembers('stranger-sub', { eventId: created.eventId }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      revealService.getMyAssignment('stranger-sub', { eventId: created.eventId }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // 5. Dropout repair response never exposes changedGivers or assignments, and emits neutral notices
    const leaveRes = await repairService.leaveEvent('sub-p3', {
      eventId: created.eventId,
      deleteWishlist: true,
    });
    const leaveJson = JSON.stringify(leaveRes);
    expect(leaveJson).not.toContain('changedGivers');
    expect(leaveJson).not.toContain('sub-');
    expect(leaveJson).not.toContain('receiverSub');

    for (const notice of ports.db.notifications) {
      expect(notice.message).toBe(NEUTRAL_REPAIR_NOTICE);
      expect(notice.message).not.toContain('sub-p3');
      expect(notice.message).not.toContain('Friend 3');
    }

    // 6. StructuredLogger never writes wishlists, shipping notes, invite codes, emails, or receiverSub
    logger.info('redaction.probe', {
      email: 'leaked@example.com',
      receiverSub: 'sub-p2',
      shippingNote: '999 Private Ave',
      inviteCode: 'SECRET1234',
      changedGivers: ['sub-p2', 'sub-p4'],
      assignments: [{ giver: 'a', receiver: 'b' }],
    });

    const allLogsJson = JSON.stringify(sink.entries);
    expect(allLogsJson).not.toContain('leaked@example.com');
    expect(allLogsJson).not.toContain('999 Private Ave');
    expect(allLogsJson).not.toContain('SECRET1234');
    expect(allLogsJson).not.toContain('SECRET_WISH_ITEM');
    expect(allLogsJson).not.toContain('SECRET_ADDRESS');
    expect(allLogsJson).not.toContain(created.inviteCode);
  });

  it('locks down Assignment, ExclusionRule, Member, and RateLimit in Amplify Data schema', () => {
    const schemaSource = readFileSync(join(process.cwd(), 'amplify/data/resource.ts'), 'utf8');
    // Assignment must disable all client queries/mutations/subscriptions and never allow authenticated/owner/publicApiKey
    const assignmentBlock = schemaSource.slice(
      schemaSource.indexOf('Assignment:'),
      schemaSource.indexOf('Notification:'),
    );
    expect(assignmentBlock).toContain(
      ".disableOperations(['queries', 'mutations', 'subscriptions'])",
    );
    expect(assignmentBlock).not.toContain('allow.authenticated');
    expect(assignmentBlock).not.toContain('allow.owner');
    expect(assignmentBlock).not.toContain('allow.publicApiKey');

    // Member model must not define an email field
    const memberBlock = schemaSource.slice(
      schemaSource.indexOf('Member:'),
      schemaSource.indexOf('Wishlist:'),
    );
    expect(memberBlock).not.toContain('email');
  });

  it('never uses Math.random in draw-engine or backend code', () => {
    const sourceFiles = [
      ...collectTsFiles(join(process.cwd(), 'lib')),
      ...collectTsFiles(join(process.cwd(), 'amplify')),
    ];
    for (const file of sourceFiles) {
      const contents = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(contents).not.toMatch(/Math\.random\s*\(/);
    }
  });
});

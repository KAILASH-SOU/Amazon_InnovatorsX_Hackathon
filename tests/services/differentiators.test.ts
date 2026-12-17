/**
 * Tests for Phase 6 differentiators: anonymous Santa <-> Giftee messaging
 * and commit-and-reveal SHA-256 fairness verification.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SeededRandomSource } from '../../lib/draw-engine';
import { createInMemoryAdapters } from '../../amplify/functions/_shared/adapters/inMemoryAdapters';
import { InMemoryLogSink, StructuredLogger } from '../../amplify/functions/_shared/logger';
import { CommitmentService } from '../../amplify/functions/_shared/services/commitmentService';
import { DrawService } from '../../amplify/functions/_shared/services/drawService';
import { EventService } from '../../amplify/functions/_shared/services/eventService';
import { JoinService } from '../../amplify/functions/_shared/services/joinService';
import { MessageService } from '../../amplify/functions/_shared/services/messageService';
import { RevealService } from '../../amplify/functions/_shared/services/revealService';

function createRig() {
  const clock = { now: () => new Date('2026-12-15T12:00:00Z') };
  let n = 0;
  const ids = {
    newId: () => `id-${String(++n)}`,
    newInviteCode: () => `INV${String(++n).padStart(7, '0')}`,
    newSalt: () => `salt-hex-${String(++n)}`,
  };
  const logger = new StructuredLogger(new InMemoryLogSink(), () => clock.now());
  const ports = createInMemoryAdapters(clock);
  return {
    ports,
    eventService: new EventService(ports.eventStore, ports.memberStore, ids, clock, logger),
    joinService: new JoinService(
      ports.eventStore,
      ports.memberStore,
      ports.rateLimiter,
      clock,
      logger,
    ),
    drawService: new DrawService(
      ports.eventStore,
      ports.memberStore,
      ports.exclusionStore,
      ports.rateLimiter,
      new SeededRandomSource(17),
      clock,
      logger,
      50,
      ports.commitmentStore,
      ids,
    ),
    revealService: new RevealService(
      ports.eventStore,
      ports.memberStore,
      ports.assignmentStore,
      ports.wishlistStore,
      clock,
      logger,
    ),
    messageService: new MessageService(
      ports.eventStore,
      ports.memberStore,
      ports.assignmentStore,
      ports.messageStore,
      ids,
      clock,
      logger,
    ),
    commitmentService: new CommitmentService(
      ports.eventStore,
      ports.memberStore,
      ports.commitmentStore,
      clock,
      logger,
    ),
  };
}

describe('differentiators', () => {
  it('supports anonymous Santa <-> Giftee Q&A without leaking Santa identity', async () => {
    const rig = createRig();
    const ev = await rig.eventService.createEvent('u1', {
      name: 'Q&A Event',
      budgetAmount: 35,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'BALANCED',
      avoidMutualPairs: true,
      displayName: 'Alice',
    });
    await rig.joinService.joinEvent('u2', { inviteCode: ev.inviteCode, displayName: 'Bob' });
    await rig.joinService.joinEvent('u3', { inviteCode: ev.inviteCode, displayName: 'Carol' });
    await rig.drawService.drawEvent('u1', { eventId: ev.eventId });

    const u1Assign = await rig.revealService.getMyAssignment('u1', { eventId: ev.eventId });
    const gifteeSub = u1Assign.receiverSub;
    if (!gifteeSub) throw new Error('Missing receiverSub');

    await rig.messageService.sendMessage('u1', {
      eventId: ev.eventId,
      role: 'SANTA',
      body: 'Do you prefer dark or milk chocolate?',
    });

    const gifteeThread = await rig.messageService.getThread(gifteeSub, {
      eventId: ev.eventId,
      role: 'GIFTEE',
    });
    expect(gifteeThread.counterpartLabel).toBe('Your Secret Santa');
    expect(JSON.stringify(gifteeThread)).not.toContain('u1');
    expect(JSON.stringify(gifteeThread)).not.toContain('Alice');
    expect(gifteeThread.messages[0]?.body).toBe('Do you prefer dark or milk chocolate?');

    await rig.messageService.sendMessage(gifteeSub, {
      eventId: ev.eventId,
      role: 'GIFTEE',
      body: 'Dark chocolate please!',
    });

    const santaThread = await rig.messageService.getThread('u1', {
      eventId: ev.eventId,
      role: 'SANTA',
    });
    expect(santaThread.messages).toHaveLength(2);
    expect(santaThread.messages[1]?.body).toBe('Dark chocolate please!');
  });

  it('publishes SHA-256 commitment at draw time and verifies salt on reveal', async () => {
    const rig = createRig();
    const ev = await rig.eventService.createEvent('u1', {
      name: 'Commit Event',
      budgetAmount: 35,
      currency: 'USD',
      exchangeDate: '2026-12-25',
      defaultPrivacyLevel: 'BALANCED',
      avoidMutualPairs: true,
      displayName: 'Alice',
    });
    await rig.joinService.joinEvent('u2', { inviteCode: ev.inviteCode, displayName: 'Bob' });
    await rig.joinService.joinEvent('u3', { inviteCode: ev.inviteCode, displayName: 'Carol' });

    const drawRes = await rig.drawService.drawEvent('u1', { eventId: ev.eventId });
    expect(drawRes.ok).toBe(true);
    if (!drawRes.ok) return;
    expect(drawRes.commitmentHash).toMatch(/^[a-f0-9]{64}$/);

    // Non-organizer cannot trigger initial reveal
    await expect(
      rig.commitmentService.revealCommitment('u2', { eventId: ev.eventId }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const revealed = await rig.commitmentService.revealCommitment('u1', { eventId: ev.eventId });
    expect(revealed.commitmentHash).toBe(drawRes.commitmentHash);
    const verifiedHash = createHash('sha256')
      .update(`${revealed.salt}:${revealed.canonicalJson}`)
      .digest('hex');
    expect(verifiedHash).toBe(drawRes.commitmentHash);
  });
});

/**
 * Orchestrates the single-use Secret Santa draw using the pure draw-engine.
 * Never returns or logs assignments; returns only { ok } or { infeasible, explanation }.
 */
import {
  ExclusionConstraint,
  drawAssignments,
  type RandomSource,
} from '../../../../lib/draw-engine';
import { DomainError } from '../errors';
import { MAX_EVENT_PARTICIPANTS, eventIdInputSchema } from '../validation';
import type {
  AssignmentRecord,
  Clock,
  CommitmentStore,
  EventStore,
  ExclusionStore,
  IdGenerator,
  MemberStore,
  RateLimiter,
} from '../ports';
import type { StructuredLogger } from '../logger';
import { buildDrawCommitment } from './commitmentService';

export type DrawEventResult =
  | {
      readonly ok: true;
      readonly infeasible: false;
      readonly drawnCount: number;
      readonly mutualPairsAvoided: boolean;
      readonly commitmentHash?: string;
    }
  | {
      readonly ok: false;
      readonly infeasible: true;
      readonly explanation: string;
      readonly offendingGivers: readonly string[];
      readonly allowedReceivers: readonly string[];
    };

export class DrawService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly exclusions: ExclusionStore,
    private readonly rateLimiter: RateLimiter,
    private readonly rng: RandomSource,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
    private readonly maxParticipants: number = MAX_EVENT_PARTICIPANTS,
    private readonly commitments?: CommitmentStore,
    private readonly ids?: IdGenerator,
  ) {}

  async drawEvent(callerSub: string, rawInput: unknown): Promise<DrawEventResult> {
    const allowed = await this.rateLimiter.checkAndConsume(`draw:${callerSub}`, 5, 60);
    if (!allowed) {
      throw new DomainError('RATE_LIMITED', 'Too many draw attempts. Please wait a minute.');
    }

    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.organizerSub !== callerSub) {
      throw new DomainError('FORBIDDEN', 'Only the organizer can start the draw.');
    }
    if (event.status !== 'OPEN') {
      throw new DomainError('CONFLICT', 'This event has already been drawn.');
    }

    const allMembers = await this.members.listByEvent(event.id);
    const activeMembers = allMembers.filter((m) => m.status === 'ACTIVE');
    if (activeMembers.length > this.maxParticipants) {
      throw new DomainError(
        'GROUP_FULL',
        `Cannot draw more than ${String(this.maxParticipants)} active participants.`,
      );
    }

    const displayNameBySub = new Map<string, string>();
    for (const m of activeMembers) {
      displayNameBySub.set(m.userSub, m.displayName);
    }

    const rules = await this.exclusions.listByEvent(event.id);
    const exclusionConstraint = new ExclusionConstraint(
      rules.map((r) => ({ memberA: r.memberA, memberB: r.memberB, symmetric: true })),
    );

    const drawResult = drawAssignments(
      activeMembers.map((m) => m.userSub),
      [exclusionConstraint],
      this.rng,
      {
        avoidMutualPairs: event.avoidMutualPairs,
        formatMemberName: (sub) => displayNameBySub.get(sub) ?? sub,
      },
    );

    if (!drawResult.ok) {
      if (drawResult.error.code === 'INFEASIBLE') {
        const { violation } = drawResult.error;
        this.logger.info('event.draw_infeasible', {
          eventId: event.id,
          offendingCount: violation.offendingGivers.length,
          allowedCount: violation.allowedReceivers.length,
        });
        return {
          ok: false,
          infeasible: true,
          explanation: violation.explanation,
          offendingGivers: violation.offendingGivers.map((s) => displayNameBySub.get(s) ?? s),
          allowedReceivers: violation.allowedReceivers.map((s) => displayNameBySub.get(s) ?? s),
        };
      }
      throw new DomainError('VALIDATION_ERROR', drawResult.error.message);
    }

    const nowIso = this.clock.now().toISOString();
    const assignments: AssignmentRecord[] = Array.from(drawResult.value.assignments.entries()).map(
      ([giverSub, receiverSub]) => ({
        eventId: event.id,
        giverSub,
        receiverSub,
        updatedAt: nowIso,
      }),
    );

    const commitment =
      this.commitments && this.ids
        ? buildDrawCommitment(event.id, assignments, displayNameBySub, this.ids.newSalt(), nowIso)
        : undefined;

    await this.events.commitInitialDraw({
      eventId: event.id,
      assignments,
      commitmentHash: commitment?.commitmentHash,
      updatedAt: nowIso,
    });

    if (commitment && this.commitments) {
      await this.commitments.putCommitment(commitment);
    }

    this.logger.info('event.drawn', {
      eventId: event.id,
      participantCount: assignments.length,
      mutualPairsAvoided: drawResult.value.mutualPairsAvoided,
    });

    return {
      ok: true,
      infeasible: false,
      drawnCount: assignments.length,
      mutualPairsAvoided: drawResult.value.mutualPairsAvoided,
      commitmentHash: commitment?.commitmentHash,
    };
  }
}

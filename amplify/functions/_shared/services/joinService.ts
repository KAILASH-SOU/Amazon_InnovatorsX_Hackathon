/**
 * Handles joining an event via crypto-random expiring invite code.
 * Enforces rate limits, event OPEN status, and the 50-participant transaction cap.
 */
import { DomainError } from '../errors';
import { MAX_EVENT_PARTICIPANTS, joinEventInputSchema } from '../validation';
import type { Clock, EventStore, MemberRecord, MemberStore, RateLimiter } from '../ports';
import type { StructuredLogger } from '../logger';

export interface JoinEventResult {
  readonly eventId: string;
  readonly eventName: string;
  readonly alreadyJoined: boolean;
}

export class JoinService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly rateLimiter: RateLimiter,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
    private readonly maxParticipants: number = MAX_EVENT_PARTICIPANTS,
  ) {}

  async joinEvent(callerSub: string, rawInput: unknown): Promise<JoinEventResult> {
    const allowed = await this.rateLimiter.checkAndConsume(`join:${callerSub}`, 10, 60);
    if (!allowed) {
      throw new DomainError('RATE_LIMITED', 'Too many join attempts. Please wait a minute.');
    }

    const parsed = joinEventInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid invite code or display name.',
      );
    }

    const event = await this.events.getByInviteCode(parsed.data.inviteCode);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Invite link is invalid.');
    }

    const now = this.clock.now();
    if (new Date(event.inviteExpiresAt).getTime() <= now.getTime()) {
      throw new DomainError('INVITE_EXPIRED', 'This invite link has expired.');
    }

    const existing = await this.members.getByEventAndUser(event.id, callerSub);
    if (existing && existing.status === 'ACTIVE') {
      return {
        eventId: event.id,
        eventName: event.name,
        alreadyJoined: true,
      };
    }

    if (event.status !== 'OPEN') {
      throw new DomainError('CONFLICT', 'This Secret Santa draw has already taken place.');
    }

    const currentMembers = await this.members.listByEvent(event.id);
    const activeCount = currentMembers.filter((m) => m.status === 'ACTIVE').length;
    if (activeCount >= this.maxParticipants) {
      throw new DomainError(
        'GROUP_FULL',
        `This event has reached the maximum of ${String(this.maxParticipants)} participants.`,
      );
    }

    const nowIso = now.toISOString();
    const member: MemberRecord = {
      eventId: event.id,
      userSub: callerSub,
      displayName: parsed.data.displayName,
      status: 'ACTIVE',
      giftSent: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.events.addMemberToEvent(event.id, member);
    this.logger.info('event.joined', { eventId: event.id, userSub: callerSub });

    return {
      eventId: event.id,
      eventName: event.name,
      alreadyJoined: false,
    };
  }
}

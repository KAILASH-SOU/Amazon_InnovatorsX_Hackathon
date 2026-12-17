/**
 * Event creation and member listing services.
 * Ensures only members of an event can list its participants and never exposes emails.
 */
import { DomainError } from '../errors';
import {
  DEFAULT_INVITE_TTL_HOURS,
  createEventInputSchema,
  eventIdInputSchema,
} from '../validation';
import type {
  Clock,
  EventRecord,
  EventStatus,
  EventStore,
  IdGenerator,
  MemberRecord,
  MemberStatus,
  MemberStore,
  RateLimiter,
} from '../ports';
import type { StructuredLogger } from '../logger';

export interface CreateEventResult {
  readonly eventId: string;
  readonly inviteCode: string;
  readonly inviteExpiresAt: string;
  readonly status: EventStatus;
}

export interface PublicMemberSummary {
  readonly userSub: string;
  readonly displayName: string;
  readonly status: MemberStatus;
}

export class EventService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
    private readonly inviteTtlHours: number = DEFAULT_INVITE_TTL_HOURS,
    private readonly rateLimiter?: RateLimiter,
  ) {}

  async createEvent(callerSub: string, rawInput: unknown): Promise<CreateEventResult> {
    if (this.rateLimiter) {
      const allowed = await this.rateLimiter.checkAndConsume(`create:${callerSub}`, 5, 60);
      if (!allowed) {
        throw new DomainError('RATE_LIMITED', 'Too many events created. Please wait a minute.');
      }
    }
    const parsed = createEventInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid event input.',
      );
    }

    const now = this.clock.now();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + this.inviteTtlHours * 3600 * 1000).toISOString();
    const eventId = this.ids.newId();
    const inviteCode = this.ids.newInviteCode();

    const event: EventRecord = {
      id: eventId,
      name: parsed.data.name,
      organizerSub: callerSub,
      budgetAmount: parsed.data.budgetAmount,
      currency: parsed.data.currency,
      exchangeDate: parsed.data.exchangeDate,
      status: 'OPEN',
      inviteCode,
      inviteExpiresAt: expiresAt,
      defaultPrivacyLevel: parsed.data.defaultPrivacyLevel,
      avoidMutualPairs: parsed.data.avoidMutualPairs,
      memberSubs: [callerSub],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const organizerMember: MemberRecord = {
      eventId,
      userSub: callerSub,
      displayName: parsed.data.displayName,
      status: 'ACTIVE',
      giftSent: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await this.events.createWithOrganizer(event, organizerMember);
    this.logger.info('event.created', { eventId, organizerSub: callerSub });

    return {
      eventId,
      inviteCode,
      inviteExpiresAt: expiresAt,
      status: 'OPEN',
    };
  }

  async getEventMembers(
    callerSub: string,
    rawInput: unknown,
  ): Promise<readonly PublicMemberSummary[]> {
    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }

    const callerMember = await this.members.getByEventAndUser(event.id, callerSub);
    if (!callerMember && event.organizerSub !== callerSub) {
      throw new DomainError('FORBIDDEN', 'Only event participants can view the member list.');
    }

    const allMembers = await this.members.listByEvent(event.id);
    return allMembers.map((m) => ({
      userSub: m.userSub,
      displayName: m.displayName,
      status: m.status,
    }));
  }
}

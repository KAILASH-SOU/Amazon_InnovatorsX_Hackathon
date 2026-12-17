/**
 * Organizer-only management of symmetric exclusion rules.
 * Participants never have read access to exclusion rules.
 */
import { DomainError } from '../errors';
import {
  addExclusionInputSchema,
  eventIdInputSchema,
  removeExclusionInputSchema,
} from '../validation';
import type { Clock, EventStore, ExclusionRuleRecord, ExclusionStore, MemberStore } from '../ports';
import type { StructuredLogger } from '../logger';

export function buildExclusionRuleKey(memberA: string, memberB: string): string {
  return memberA < memberB ? `${memberA}#${memberB}` : `${memberB}#${memberA}`;
}

export class ExclusionService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly exclusions: ExclusionStore,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
  ) {}

  async listRules(callerSub: string, rawInput: unknown): Promise<readonly ExclusionRuleRecord[]> {
    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.organizerSub !== callerSub) {
      throw new DomainError('FORBIDDEN', 'Only the organizer can view exclusion rules.');
    }

    return this.exclusions.listByEvent(event.id);
  }

  async addRule(callerSub: string, rawInput: unknown): Promise<ExclusionRuleRecord> {
    const parsed = addExclusionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid exclusion rule.',
      );
    }

    const { eventId, memberA, memberB } = parsed.data;
    const event = await this.events.getById(eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.organizerSub !== callerSub) {
      throw new DomainError('FORBIDDEN', 'Only the organizer can modify exclusion rules.');
    }
    if (event.status !== 'OPEN') {
      throw new DomainError('CONFLICT', 'Cannot change exclusions after the draw has run.');
    }

    const [aMember, bMember] = await Promise.all([
      this.members.getByEventAndUser(eventId, memberA),
      this.members.getByEventAndUser(eventId, memberB),
    ]);
    if (!aMember || aMember.status !== 'ACTIVE' || !bMember || bMember.status !== 'ACTIVE') {
      throw new DomainError('VALIDATION_ERROR', 'Both members must be active participants.');
    }

    const [first, second] = memberA < memberB ? [memberA, memberB] : [memberB, memberA];
    const rule: ExclusionRuleRecord = {
      eventId,
      ruleKey: buildExclusionRuleKey(first, second),
      organizerSub: callerSub,
      memberA: first,
      memberB: second,
      createdAt: this.clock.now().toISOString(),
    };

    await this.exclusions.putRule(rule);
    this.logger.info('exclusion.added', { eventId, ruleKey: rule.ruleKey });
    return rule;
  }

  async removeRule(callerSub: string, rawInput: unknown): Promise<{ readonly deleted: boolean }> {
    const parsed = removeExclusionInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId and ruleKey are required.');
    }

    const { eventId, ruleKey } = parsed.data;
    const event = await this.events.getById(eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.organizerSub !== callerSub) {
      throw new DomainError('FORBIDDEN', 'Only the organizer can remove exclusion rules.');
    }
    if (event.status !== 'OPEN') {
      throw new DomainError('CONFLICT', 'Cannot change exclusions after the draw has run.');
    }

    await this.exclusions.deleteRule(eventId, ruleKey);
    this.logger.info('exclusion.removed', { eventId, ruleKey });
    return { deleted: true };
  }
}

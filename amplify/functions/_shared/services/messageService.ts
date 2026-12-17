/**
 * Anonymous Santa <-> Giftee Q&A service.
 * Resolves the private threadKey server-side from Assignment without ever exposing giverSub to the giftee.
 */
import { DomainError } from '../errors';
import { getSantaThreadInputSchema, sendSantaMessageInputSchema } from '../validation';
import type {
  AssignmentStore,
  Clock,
  EventStore,
  IdGenerator,
  MemberStore,
  MessageRecord,
  MessageStore,
  RateLimiter,
  SantaThreadRole,
} from '../ports';
import type { StructuredLogger } from '../logger';

export interface PublicMessageView {
  readonly messageId: string;
  readonly senderRole: SantaThreadRole;
  readonly body: string;
  readonly createdAt: string;
}

export interface SantaThreadResult {
  readonly counterpartLabel: string;
  readonly messages: readonly PublicMessageView[];
}

export class MessageService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly assignments: AssignmentStore,
    private readonly messages: MessageStore,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
    private readonly rateLimiter?: RateLimiter,
  ) {}

  async sendMessage(callerSub: string, rawInput: unknown): Promise<PublicMessageView> {
    if (this.rateLimiter) {
      const allowed = await this.rateLimiter.checkAndConsume(`msg:${callerSub}`, 20, 60);
      if (!allowed) {
        throw new DomainError('RATE_LIMITED', 'Too many messages sent. Please wait a minute.');
      }
    }
    const parsed = sendSantaMessageInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Invalid message input.',
      );
    }

    const { eventId, role, body } = parsed.data;
    const { threadKey } = await this.resolveThread(eventId, callerSub, role);
    const nowIso = this.clock.now().toISOString();
    const message: MessageRecord = {
      threadKey,
      messageId: `${nowIso}#${this.ids.newId()}`,
      eventId,
      senderRole: role,
      body,
      createdAt: nowIso,
    };

    await this.messages.putMessage(message);
    this.logger.info('santa_message.sent', { eventId, senderRole: role });

    return {
      messageId: message.messageId,
      senderRole: message.senderRole,
      body: message.body,
      createdAt: message.createdAt,
    };
  }

  async getThread(callerSub: string, rawInput: unknown): Promise<SantaThreadResult> {
    const parsed = getSantaThreadInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId and role are required.');
    }

    const { eventId, role } = parsed.data;
    const { threadKey, counterpartLabel } = await this.resolveThread(eventId, callerSub, role);
    const records = await this.messages.listByThread(threadKey);

    return {
      counterpartLabel,
      messages: records.map((m) => ({
        messageId: m.messageId,
        senderRole: m.senderRole,
        body: m.body,
        createdAt: m.createdAt,
      })),
    };
  }

  private async resolveThread(
    eventId: string,
    callerSub: string,
    role: SantaThreadRole,
  ): Promise<{ readonly threadKey: string; readonly counterpartLabel: string }> {
    const event = await this.events.getById(eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.status === 'OPEN') {
      throw new DomainError('CONFLICT', 'Messaging opens once names are drawn.');
    }

    const callerMember = await this.members.getByEventAndUser(eventId, callerSub);
    if (!callerMember || callerMember.status !== 'ACTIVE') {
      throw new DomainError('FORBIDDEN', 'Only active participants can access Santa messages.');
    }

    if (role === 'SANTA') {
      const assignment = await this.assignments.getForGiver(eventId, callerSub);
      if (!assignment) {
        throw new DomainError('NOT_FOUND', 'Your assignment was not found.');
      }
      const giftee = await this.members.getByEventAndUser(eventId, assignment.receiverSub);
      return {
        threadKey: `${eventId}#${callerSub}#${assignment.receiverSub}`,
        counterpartLabel: giftee?.displayName ?? 'Your Giftee',
      };
    }

    const allAssignments = await this.assignments.listByEvent(eventId);
    const incoming = allAssignments.find((a) => a.receiverSub === callerSub);
    if (!incoming) {
      throw new DomainError('NOT_FOUND', 'No Secret Santa assignment found for you.');
    }
    return {
      threadKey: `${eventId}#${incoming.giverSub}#${callerSub}`,
      counterpartLabel: 'Your Secret Santa',
    };
  }
}

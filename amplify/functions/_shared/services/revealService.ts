/**
 * Private reveal services: returns ONLY the caller's own assigned giftee and that giftee's wishlist.
 * Never returns who drew the caller or any other member's assignment.
 */
import { DomainError } from '../errors';
import { eventIdInputSchema, sanitizeWishlistUrl } from '../validation';
import type {
  AssignmentStore,
  Clock,
  EventStore,
  MemberStore,
  WishlistItemRecord,
  WishlistStore,
} from '../ports';
import type { StructuredLogger } from '../logger';

export interface MyAssignmentResult {
  readonly drawn: boolean;
  readonly receiverSub?: string;
  readonly receiverDisplayName?: string;
  readonly giftSent: boolean;
}

export interface GifteeWishlistResult {
  readonly receiverDisplayName: string;
  readonly items: readonly WishlistItemRecord[];
  readonly shippingNote?: string;
  readonly updatedAt?: string;
}

export class RevealService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly assignments: AssignmentStore,
    private readonly wishlists: WishlistStore,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
  ) {}

  async getMyAssignment(callerSub: string, rawInput: unknown): Promise<MyAssignmentResult> {
    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }

    const callerMember = await this.members.getByEventAndUser(event.id, callerSub);
    if (!callerMember || callerMember.status !== 'ACTIVE') {
      throw new DomainError('FORBIDDEN', 'Only active participants can view their assignment.');
    }

    if (event.status === 'OPEN') {
      return { drawn: false, giftSent: false };
    }

    const assignment = await this.assignments.getForGiver(event.id, callerSub);
    if (!assignment) {
      throw new DomainError('NOT_FOUND', 'No assignment found for your account in this event.');
    }

    const receiver = await this.members.getByEventAndUser(event.id, assignment.receiverSub);
    this.logger.info('reveal.viewed', { eventId: event.id, giverSub: callerSub });

    return {
      drawn: true,
      receiverSub: assignment.receiverSub,
      receiverDisplayName: receiver?.displayName ?? 'Secret Participant',
      giftSent: callerMember.giftSent,
    };
  }

  async getGifteeWishlist(callerSub: string, rawInput: unknown): Promise<GifteeWishlistResult> {
    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }

    const callerMember = await this.members.getByEventAndUser(event.id, callerSub);
    if (!callerMember || callerMember.status !== 'ACTIVE') {
      throw new DomainError('FORBIDDEN', 'Only active participants can view a giftee wishlist.');
    }
    if (event.status === 'OPEN') {
      throw new DomainError('CONFLICT', 'Draw has not taken place yet.');
    }

    const assignment = await this.assignments.getForGiver(event.id, callerSub);
    if (!assignment) {
      throw new DomainError('NOT_FOUND', 'Assignment not found.');
    }

    const [receiver, wishlist] = await Promise.all([
      this.members.getByEventAndUser(event.id, assignment.receiverSub),
      this.wishlists.getByEventAndOwner(event.id, assignment.receiverSub),
    ]);

    const safeItems: WishlistItemRecord[] = (wishlist?.items ?? []).map((item) => ({
      title: item.title,
      url: sanitizeWishlistUrl(item.url),
      approxPrice: item.approxPrice,
      note: item.note,
    }));

    return {
      receiverDisplayName: receiver?.displayName ?? 'Secret Participant',
      items: safeItems,
      shippingNote: wishlist?.shippingNote,
      updatedAt: wishlist?.updatedAt,
    };
  }

  async markGiftSent(
    callerSub: string,
    rawInput: unknown,
    giftSent: boolean,
  ): Promise<{ readonly giftSent: boolean }> {
    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.status === 'OPEN') {
      throw new DomainError('CONFLICT', 'Cannot mark a gift sent before the draw.');
    }

    const callerMember = await this.members.getByEventAndUser(event.id, callerSub);
    if (!callerMember || callerMember.status !== 'ACTIVE') {
      throw new DomainError('FORBIDDEN', 'Only active participants can update gift status.');
    }

    await this.members.markGiftSent(event.id, callerSub, giftSent, this.clock.now().toISOString());
    this.logger.info('gift.status_updated', { eventId: event.id, giverSub: callerSub, giftSent });
    return { giftSent };
  }
}

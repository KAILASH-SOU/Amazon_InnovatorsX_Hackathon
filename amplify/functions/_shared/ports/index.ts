/**
 * Interface-Segregated ports decoupling application services from DynamoDB, clocks, IDs, and notifications.
 */
import type { PrivacyLevel } from '../../../../lib/draw-engine';

export type EventStatus = 'OPEN' | 'DRAWN' | 'COMPLETED';
export type MemberStatus = 'ACTIVE' | 'DROPPED';

export interface EventRecord {
  readonly id: string;
  readonly name: string;
  readonly organizerSub: string;
  readonly budgetAmount: number;
  readonly currency: string;
  readonly exchangeDate: string;
  readonly status: EventStatus;
  readonly inviteCode: string;
  readonly inviteExpiresAt: string;
  readonly defaultPrivacyLevel: PrivacyLevel;
  readonly avoidMutualPairs: boolean;
  readonly memberSubs: readonly string[];
  readonly commitmentHash?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface MemberRecord {
  readonly eventId: string;
  readonly userSub: string;
  readonly displayName: string;
  readonly status: MemberStatus;
  readonly giftSent: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WishlistItemRecord {
  readonly title: string;
  readonly url?: string;
  readonly approxPrice?: number;
  readonly note?: string;
}

export interface WishlistRecord {
  readonly eventId: string;
  readonly ownerSub: string;
  readonly items: readonly WishlistItemRecord[];
  readonly shippingNote?: string;
  readonly updatedAt: string;
}

export interface ExclusionRuleRecord {
  readonly eventId: string;
  readonly ruleKey: string;
  readonly organizerSub: string;
  readonly memberA: string;
  readonly memberB: string;
  readonly createdAt: string;
}

export interface AssignmentRecord {
  readonly eventId: string;
  readonly giverSub: string;
  readonly receiverSub: string;
  readonly updatedAt: string;
}

export interface NotificationRecord {
  readonly recipientSub: string;
  readonly notificationId: string;
  readonly eventId: string;
  readonly message: string;
  readonly read: boolean;
  readonly createdAt: string;
}

export type SantaThreadRole = 'SANTA' | 'GIFTEE';

export interface MessageRecord {
  readonly threadKey: string;
  readonly messageId: string;
  readonly eventId: string;
  readonly senderRole: SantaThreadRole;
  readonly body: string;
  readonly createdAt: string;
}

export interface DrawCommitmentRecord {
  readonly eventId: string;
  readonly commitmentHash: string;
  readonly salt: string;
  readonly canonicalJson: string;
  readonly updatedAt: string;
}

export interface EventStore {
  getById(eventId: string): Promise<EventRecord | null>;
  getByInviteCode(inviteCode: string): Promise<EventRecord | null>;
  createWithOrganizer(event: EventRecord, organizerMember: MemberRecord): Promise<void>;
  addMemberToEvent(eventId: string, member: MemberRecord): Promise<void>;
  commitInitialDraw(params: {
    readonly eventId: string;
    readonly assignments: readonly AssignmentRecord[];
    readonly commitmentHash?: string;
    readonly updatedAt: string;
  }): Promise<void>;
  commitRepair(params: {
    readonly eventId: string;
    readonly dropoutSub: string;
    readonly nextMemberSubs: readonly string[];
    readonly nextAssignments: readonly AssignmentRecord[];
    readonly deleteDropoutWishlist: boolean;
    readonly notifications: readonly NotificationRecord[];
    readonly commitmentHash?: string;
    readonly updatedAt: string;
  }): Promise<void>;
  markCompleted(eventId: string, updatedAt: string): Promise<void>;
}

export interface MessageStore {
  listByThread(threadKey: string): Promise<readonly MessageRecord[]>;
  putMessage(message: MessageRecord): Promise<void>;
}

export interface CommitmentStore {
  getByEvent(eventId: string): Promise<DrawCommitmentRecord | null>;
  putCommitment(record: DrawCommitmentRecord): Promise<void>;
}

export interface MemberStore {
  listByEvent(eventId: string): Promise<readonly MemberRecord[]>;
  getByEventAndUser(eventId: string, userSub: string): Promise<MemberRecord | null>;
  markGiftSent(
    eventId: string,
    userSub: string,
    giftSent: boolean,
    updatedAt: string,
  ): Promise<void>;
}

export interface ExclusionStore {
  listByEvent(eventId: string): Promise<readonly ExclusionRuleRecord[]>;
  putRule(rule: ExclusionRuleRecord): Promise<void>;
  deleteRule(eventId: string, ruleKey: string): Promise<void>;
}

export interface WishlistStore {
  getByEventAndOwner(eventId: string, ownerSub: string): Promise<WishlistRecord | null>;
  putWishlist(wishlist: WishlistRecord): Promise<void>;
  deleteByEventAndOwner(eventId: string, ownerSub: string): Promise<void>;
}

export interface AssignmentStore {
  getForGiver(eventId: string, giverSub: string): Promise<AssignmentRecord | null>;
  listByEvent(eventId: string): Promise<readonly AssignmentRecord[]>;
}

export interface Notifier {
  sendNeutralUpdate(
    eventId: string,
    recipientSubs: readonly string[],
    message: string,
    createdAt: string,
  ): Promise<void>;
}

export interface RateLimiter {
  checkAndConsume(key: string, maxRequests: number, windowSeconds: number): Promise<boolean>;
}

export interface Clock {
  now(): Date;
}

export interface IdGenerator {
  newId(): string;
  newInviteCode(): string;
  newSalt(): string;
}

/**
 * In-memory fakes implementing every storage, notification, and rate-limiter port
 * for fast unit tests, privacy assertions, and shared adapter contract tests.
 */
import { DomainError } from '../errors';
import type {
  AssignmentRecord,
  AssignmentStore,
  Clock,
  CommitmentStore,
  DrawCommitmentRecord,
  EventRecord,
  EventStore,
  ExclusionRuleRecord,
  ExclusionStore,
  MemberRecord,
  MemberStore,
  MessageRecord,
  MessageStore,
  NotificationRecord,
  Notifier,
  RateLimiter,
  WishlistRecord,
  WishlistStore,
} from '../ports';

export class InMemoryDatabase
  implements EventStore, MemberStore, WishlistStore, Notifier, RateLimiter
{
  readonly events = new Map<string, EventRecord>();
  readonly members = new Map<string, MemberRecord>();
  readonly exclusions = new Map<string, ExclusionRuleRecord>();
  readonly wishlists = new Map<string, WishlistRecord>();
  readonly assignments = new Map<string, AssignmentRecord>();
  readonly notifications: NotificationRecord[] = [];
  readonly messages = new Map<string, MessageRecord[]>();
  readonly commitments = new Map<string, DrawCommitmentRecord>();
  private readonly rateBuckets = new Map<string, { windowStartMs: number; count: number }>();

  constructor(private readonly clock: Clock = { now: () => new Date() }) {}

  async getById(eventId: string): Promise<EventRecord | null> {
    return Promise.resolve(this.events.get(eventId) ?? null);
  }

  async getByInviteCode(inviteCode: string): Promise<EventRecord | null> {
    for (const event of this.events.values()) {
      if (event.inviteCode === inviteCode) {
        return Promise.resolve(event);
      }
    }
    return Promise.resolve(null);
  }

  async createWithOrganizer(event: EventRecord, organizerMember: MemberRecord): Promise<void> {
    if (this.events.has(event.id)) {
      throw new DomainError('CONFLICT', 'Event already exists.');
    }
    this.events.set(event.id, event);
    this.members.set(pairKey(organizerMember.eventId, organizerMember.userSub), organizerMember);
    return Promise.resolve();
  }

  async addMemberToEvent(eventId: string, member: MemberRecord): Promise<void> {
    const event = this.events.get(eventId);
    if (!event || event.status !== 'OPEN') {
      throw new DomainError('CONFLICT', 'Event is not open for joining.');
    }
    const key = pairKey(eventId, member.userSub);
    this.members.set(key, member);
    const nextSubs = event.memberSubs.includes(member.userSub)
      ? event.memberSubs
      : [...event.memberSubs, member.userSub];
    this.events.set(eventId, {
      ...event,
      memberSubs: nextSubs,
      updatedAt: member.updatedAt,
    });
    return Promise.resolve();
  }

  async commitInitialDraw(params: {
    readonly eventId: string;
    readonly assignments: readonly AssignmentRecord[];
    readonly commitmentHash?: string;
    readonly updatedAt: string;
  }): Promise<void> {
    const event = this.events.get(params.eventId);
    if (!event || event.status !== 'OPEN') {
      throw new DomainError('CONFLICT', 'Event has already been drawn.');
    }
    this.events.set(params.eventId, {
      ...event,
      status: 'DRAWN',
      commitmentHash: params.commitmentHash ?? event.commitmentHash,
      updatedAt: params.updatedAt,
    });
    for (const assignment of params.assignments) {
      this.assignments.set(pairKey(assignment.eventId, assignment.giverSub), assignment);
    }
    return Promise.resolve();
  }

  async commitRepair(params: {
    readonly eventId: string;
    readonly dropoutSub: string;
    readonly nextMemberSubs: readonly string[];
    readonly nextAssignments: readonly AssignmentRecord[];
    readonly deleteDropoutWishlist: boolean;
    readonly notifications: readonly NotificationRecord[];
    readonly commitmentHash?: string;
    readonly updatedAt: string;
  }): Promise<void> {
    const memberKey = pairKey(params.eventId, params.dropoutSub);
    const existingMember = this.members.get(memberKey);
    if (!existingMember || existingMember.status !== 'ACTIVE') {
      throw new DomainError('CONFLICT', 'Member is not active in this event.');
    }
    const event = this.events.get(params.eventId);
    if (event) {
      this.events.set(params.eventId, {
        ...event,
        memberSubs: [...params.nextMemberSubs],
        commitmentHash: params.commitmentHash ?? event.commitmentHash,
        updatedAt: params.updatedAt,
      });
    }
    this.members.set(memberKey, {
      ...existingMember,
      status: 'DROPPED',
      updatedAt: params.updatedAt,
    });
    this.assignments.delete(memberKey);
    for (const assignment of params.nextAssignments) {
      this.assignments.set(pairKey(assignment.eventId, assignment.giverSub), assignment);
    }
    if (params.deleteDropoutWishlist) {
      this.wishlists.delete(memberKey);
    }
    for (const notice of params.notifications) {
      this.notifications.push(notice);
    }
    return Promise.resolve();
  }

  async markCompleted(eventId: string, updatedAt: string): Promise<void> {
    const event = this.events.get(eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    this.events.set(eventId, { ...event, status: 'COMPLETED', updatedAt });
    return Promise.resolve();
  }

  async listByEvent(eventId: string): Promise<readonly MemberRecord[]> {
    const results: MemberRecord[] = [];
    for (const m of this.members.values()) {
      if (m.eventId === eventId) results.push(m);
    }
    return Promise.resolve(results);
  }

  async getByEventAndUser(eventId: string, userSub: string): Promise<MemberRecord | null> {
    return Promise.resolve(this.members.get(pairKey(eventId, userSub)) ?? null);
  }

  async markGiftSent(
    eventId: string,
    userSub: string,
    giftSent: boolean,
    updatedAt: string,
  ): Promise<void> {
    const key = pairKey(eventId, userSub);
    const existing = this.members.get(key);
    if (!existing) {
      throw new DomainError('NOT_FOUND', 'Member not found.');
    }
    this.members.set(key, { ...existing, giftSent, updatedAt });
    return Promise.resolve();
  }

  async putRule(rule: ExclusionRuleRecord): Promise<void> {
    this.exclusions.set(pairKey(rule.eventId, rule.ruleKey), rule);
    return Promise.resolve();
  }

  async deleteRule(eventId: string, ruleKey: string): Promise<void> {
    this.exclusions.delete(pairKey(eventId, ruleKey));
    return Promise.resolve();
  }

  async getByEventAndOwner(eventId: string, ownerSub: string): Promise<WishlistRecord | null> {
    return Promise.resolve(this.wishlists.get(pairKey(eventId, ownerSub)) ?? null);
  }

  async putWishlist(wishlist: WishlistRecord): Promise<void> {
    this.wishlists.set(pairKey(wishlist.eventId, wishlist.ownerSub), wishlist);
    return Promise.resolve();
  }

  async deleteByEventAndOwner(eventId: string, ownerSub: string): Promise<void> {
    this.wishlists.delete(pairKey(eventId, ownerSub));
    return Promise.resolve();
  }

  async getForGiver(eventId: string, giverSub: string): Promise<AssignmentRecord | null> {
    return Promise.resolve(this.assignments.get(pairKey(eventId, giverSub)) ?? null);
  }

  async sendNeutralUpdate(
    eventId: string,
    recipientSubs: readonly string[],
    message: string,
    createdAt: string,
  ): Promise<void> {
    for (const recipientSub of recipientSubs) {
      this.notifications.push({
        recipientSub,
        notificationId: `${createdAt}#${recipientSub}#${String(this.notifications.length)}`,
        eventId,
        message,
        read: false,
        createdAt,
      });
    }
    return Promise.resolve();
  }

  async checkAndConsume(key: string, maxRequests: number, windowSeconds: number): Promise<boolean> {
    const nowMs = this.clock.now().getTime();
    const bucket = this.rateBuckets.get(key);
    if (!bucket || nowMs - bucket.windowStartMs >= windowSeconds * 1000) {
      this.rateBuckets.set(key, { windowStartMs: nowMs, count: 1 });
      return Promise.resolve(true);
    }
    if (bucket.count >= maxRequests) {
      return Promise.resolve(false);
    }
    bucket.count += 1;
    return Promise.resolve(true);
  }
}

export interface InMemoryPortBundle {
  readonly db: InMemoryDatabase;
  readonly eventStore: EventStore;
  readonly memberStore: MemberStore;
  readonly exclusionStore: ExclusionStore;
  readonly wishlistStore: WishlistStore;
  readonly assignmentStore: AssignmentStore;
  readonly messageStore: MessageStore;
  readonly commitmentStore: CommitmentStore;
  readonly notifier: Notifier;
  readonly rateLimiter: RateLimiter;
}

export function createInMemoryAdapters(clock?: Clock): InMemoryPortBundle {
  const db = new InMemoryDatabase(clock);
  return {
    db,
    eventStore: db,
    memberStore: db,
    exclusionStore: {
      listByEvent: (eventId) => {
        const rows: ExclusionRuleRecord[] = [];
        for (const r of db.exclusions.values()) {
          if (r.eventId === eventId) rows.push(r);
        }
        return Promise.resolve(rows);
      },
      putRule: (rule) => db.putRule(rule),
      deleteRule: (eventId, ruleKey) => db.deleteRule(eventId, ruleKey),
    },
    wishlistStore: db,
    assignmentStore: {
      getForGiver: (eventId, giverSub) => db.getForGiver(eventId, giverSub),
      listByEvent: (eventId) => {
        const rows: AssignmentRecord[] = [];
        for (const a of db.assignments.values()) {
          if (a.eventId === eventId) rows.push(a);
        }
        return Promise.resolve(rows);
      },
    },
    messageStore: {
      listByThread: (threadKey) => Promise.resolve([...(db.messages.get(threadKey) ?? [])]),
      putMessage: (msg) => {
        const existing = db.messages.get(msg.threadKey) ?? [];
        db.messages.set(msg.threadKey, [...existing, msg]);
        return Promise.resolve();
      },
    },
    commitmentStore: {
      getByEvent: (eventId) => Promise.resolve(db.commitments.get(eventId) ?? null),
      putCommitment: (record) => {
        db.commitments.set(record.eventId, record);
        return Promise.resolve();
      },
    },
    notifier: db,
    rateLimiter: db,
  };
}

function pairKey(a: string, b: string): string {
  return `${a}\u0000${b}`;
}

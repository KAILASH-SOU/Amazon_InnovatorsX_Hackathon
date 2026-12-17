/**
 * Production DynamoDB adapters implementing all storage, notification, and rate-limit ports.
 * Uses conditional TransactWriteCommands for single-use draws and atomic dropout repairs.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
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
  IdGenerator,
  MemberRecord,
  MemberStore,
  MessageRecord,
  MessageStore,
  NotificationRecord,
  Notifier,
  RateLimiter,
  WishlistItemRecord,
  WishlistRecord,
  WishlistStore,
} from '../ports';

export interface DynamoTableNames {
  readonly eventTable: string;
  readonly memberTable: string;
  readonly wishlistTable: string;
  readonly exclusionTable: string;
  readonly assignmentTable: string;
  readonly notificationTable?: string;
  readonly messageTable?: string;
  readonly commitmentTable?: string;
  readonly rateLimitTable?: string;
}

export class DynamoDataStore
  implements EventStore, MemberStore, WishlistStore, Notifier, RateLimiter
{
  private readonly doc: DynamoDBDocumentClient;

  constructor(
    private readonly tables: DynamoTableNames,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    client: DynamoDBClient = new DynamoDBClient({}),
  ) {
    this.doc = DynamoDBDocumentClient.from(client, {
      marshallOptions: { removeUndefinedValues: true },
    });
  }

  async getById(eventId: string): Promise<EventRecord | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tables.eventTable,
        Key: { id: eventId },
      }),
    );
    return res.Item ? (res.Item as EventRecord) : null;
  }

  async getByInviteCode(inviteCode: string): Promise<EventRecord | null> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tables.eventTable,
        IndexName: 'byInviteCode',
        KeyConditionExpression: 'inviteCode = :code',
        ExpressionAttributeValues: { ':code': inviteCode },
        Limit: 1,
      }),
    );
    const first = res.Items?.[0];
    return first ? (first as EventRecord) : null;
  }

  async createWithOrganizer(event: EventRecord, organizerMember: MemberRecord): Promise<void> {
    await this.doc.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: this.tables.eventTable,
              Item: { ...event, __typename: 'Event' },
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
          {
            Put: {
              TableName: this.tables.memberTable,
              Item: { ...organizerMember, __typename: 'Member' },
              ConditionExpression: 'attribute_not_exists(eventId)',
            },
          },
        ],
      }),
    );
  }

  async addMemberToEvent(eventId: string, member: MemberRecord): Promise<void> {
    try {
      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.tables.memberTable,
                Item: { ...member, __typename: 'Member' },
                ConditionExpression: 'attribute_not_exists(eventId)',
              },
            },
            {
              Update: {
                TableName: this.tables.eventTable,
                Key: { id: eventId },
                UpdateExpression:
                  'SET memberSubs = list_append(if_not_exists(memberSubs, :empty), :subList), updatedAt = :now',
                ConditionExpression: '#status = :open',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: {
                  ':empty': [],
                  ':subList': [member.userSub],
                  ':now': member.updatedAt,
                  ':open': 'OPEN',
                },
              },
            },
          ],
        }),
      );
    } catch (err) {
      if (isTransactionConflict(err)) {
        throw new DomainError('CONFLICT', 'Could not join event; draw may have already started.');
      }
      throw err;
    }
  }

  async commitInitialDraw(params: {
    readonly eventId: string;
    readonly assignments: readonly AssignmentRecord[];
    readonly commitmentHash?: string;
    readonly updatedAt: string;
  }): Promise<void> {
    try {
      const updateExpr = params.commitmentHash
        ? 'SET #status = :drawn, commitmentHash = :hash, updatedAt = :now'
        : 'SET #status = :drawn, updatedAt = :now';
      const exprValues: Record<string, unknown> = {
        ':drawn': 'DRAWN',
        ':open': 'OPEN',
        ':now': params.updatedAt,
      };
      if (params.commitmentHash) {
        exprValues[':hash'] = params.commitmentHash;
      }

      await this.doc.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Update: {
                TableName: this.tables.eventTable,
                Key: { id: params.eventId },
                UpdateExpression: updateExpr,
                ConditionExpression: '#status = :open',
                ExpressionAttributeNames: { '#status': 'status' },
                ExpressionAttributeValues: exprValues,
              },
            },
            ...params.assignments.map((assignment) => ({
              Put: {
                TableName: this.tables.assignmentTable,
                Item: {
                  ...assignment,
                  createdAt: params.updatedAt,
                  __typename: 'Assignment',
                },
                ConditionExpression: 'attribute_not_exists(eventId)',
              },
            })),
          ],
        }),
      );
    } catch (err) {
      if (isTransactionConflict(err)) {
        throw new DomainError('CONFLICT', 'Draw already completed for this event.');
      }
      throw err;
    }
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
    const eventUpdateExpr = params.commitmentHash
      ? 'SET memberSubs = :subs, commitmentHash = :hash, updatedAt = :now'
      : 'SET memberSubs = :subs, updatedAt = :now';
    const eventExprValues: Record<string, unknown> = {
      ':subs': [...params.nextMemberSubs],
      ':now': params.updatedAt,
    };
    if (params.commitmentHash) {
      eventExprValues[':hash'] = params.commitmentHash;
    }

    const transactItems: NonNullable<
      ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']
    > = [
      {
        Update: {
          TableName: this.tables.eventTable,
          Key: { id: params.eventId },
          UpdateExpression: eventUpdateExpr,
          ExpressionAttributeValues: eventExprValues,
        },
      },
      {
        Update: {
          TableName: this.tables.memberTable,
          Key: { eventId: params.eventId, userSub: params.dropoutSub },
          UpdateExpression: 'SET #status = :dropped, updatedAt = :now',
          ConditionExpression: '#status = :active',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':dropped': 'DROPPED',
            ':active': 'ACTIVE',
            ':now': params.updatedAt,
          },
        },
      },
      {
        Delete: {
          TableName: this.tables.assignmentTable,
          Key: { eventId: params.eventId, giverSub: params.dropoutSub },
        },
      },
      ...params.nextAssignments.map((assignment) => ({
        Put: {
          TableName: this.tables.assignmentTable,
          Item: {
            ...assignment,
            createdAt: params.updatedAt,
            __typename: 'Assignment',
          },
        },
      })),
    ];

    if (params.deleteDropoutWishlist) {
      transactItems.push({
        Delete: {
          TableName: this.tables.wishlistTable,
          Key: { eventId: params.eventId, ownerSub: params.dropoutSub },
        },
      });
    }

    try {
      await this.doc.send(new TransactWriteCommand({ TransactItems: transactItems }));
    } catch (err) {
      if (isTransactionConflict(err)) {
        throw new DomainError('CONFLICT', 'Could not complete repair due to concurrent update.');
      }
      throw err;
    }

    if (this.tables.notificationTable && params.notifications.length > 0) {
      await Promise.all(
        params.notifications.map((notice) =>
          this.doc.send(
            new PutCommand({
              TableName: this.tables.notificationTable,
              Item: {
                ...notice,
                updatedAt: params.updatedAt,
                __typename: 'Notification',
              },
            }),
          ),
        ),
      );
    }
  }

  async listMembersByEvent(eventId: string): Promise<readonly MemberRecord[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tables.memberTable,
        KeyConditionExpression: 'eventId = :eid',
        ExpressionAttributeValues: { ':eid': eventId },
      }),
    );
    return (res.Items ?? []) as MemberRecord[];
  }

  async getByEventAndUser(eventId: string, userSub: string): Promise<MemberRecord | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tables.memberTable,
        Key: { eventId, userSub },
      }),
    );
    return res.Item ? (res.Item as MemberRecord) : null;
  }

  async markGiftSent(
    eventId: string,
    userSub: string,
    giftSent: boolean,
    updatedAt: string,
  ): Promise<void> {
    await this.doc.send(
      new UpdateCommand({
        TableName: this.tables.memberTable,
        Key: { eventId, userSub },
        UpdateExpression: 'SET giftSent = :sent, updatedAt = :now',
        ExpressionAttributeValues: { ':sent': giftSent, ':now': updatedAt },
      }),
    );
  }

  async listExclusionsByEvent(eventId: string): Promise<readonly ExclusionRuleRecord[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tables.exclusionTable,
        KeyConditionExpression: 'eventId = :eid',
        ExpressionAttributeValues: { ':eid': eventId },
      }),
    );
    return (res.Items ?? []) as ExclusionRuleRecord[];
  }

  async putRule(rule: ExclusionRuleRecord): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tables.exclusionTable,
        Item: { ...rule, updatedAt: rule.createdAt, __typename: 'ExclusionRule' },
      }),
    );
  }

  async deleteRule(eventId: string, ruleKey: string): Promise<void> {
    await this.doc.send(
      new DeleteCommand({
        TableName: this.tables.exclusionTable,
        Key: { eventId, ruleKey },
      }),
    );
  }

  async getByEventAndOwner(eventId: string, ownerSub: string): Promise<WishlistRecord | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tables.wishlistTable,
        Key: { eventId, ownerSub },
      }),
    );
    if (!res.Item) return null;

    const rawItems = res.Item.items as unknown;
    let parsedItems: WishlistItemRecord[] = [];
    if (Array.isArray(rawItems)) {
      parsedItems = rawItems as WishlistItemRecord[];
    } else if (typeof rawItems === 'string') {
      try {
        const decoded = JSON.parse(rawItems) as unknown;
        if (Array.isArray(decoded)) {
          parsedItems = decoded as WishlistItemRecord[];
        }
      } catch {
        parsedItems = [];
      }
    }

    return {
      eventId: String(res.Item.eventId),
      ownerSub: String(res.Item.ownerSub),
      items: parsedItems,
      shippingNote: typeof res.Item.shippingNote === 'string' ? res.Item.shippingNote : undefined,
      updatedAt: String(res.Item.updatedAt ?? ''),
    };
  }

  async putWishlist(wishlist: WishlistRecord): Promise<void> {
    await this.doc.send(
      new PutCommand({
        TableName: this.tables.wishlistTable,
        Item: {
          eventId: wishlist.eventId,
          ownerSub: wishlist.ownerSub,
          items: JSON.stringify(wishlist.items),
          shippingNote: wishlist.shippingNote,
          createdAt: wishlist.updatedAt,
          updatedAt: wishlist.updatedAt,
          __typename: 'Wishlist',
        },
      }),
    );
  }

  async deleteByEventAndOwner(eventId: string, ownerSub: string): Promise<void> {
    await this.doc.send(
      new DeleteCommand({
        TableName: this.tables.wishlistTable,
        Key: { eventId, ownerSub },
      }),
    );
  }

  async getForGiver(eventId: string, giverSub: string): Promise<AssignmentRecord | null> {
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tables.assignmentTable,
        Key: { eventId, giverSub },
      }),
    );
    return res.Item ? (res.Item as AssignmentRecord) : null;
  }

  async listAssignmentsByEvent(eventId: string): Promise<readonly AssignmentRecord[]> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tables.assignmentTable,
        KeyConditionExpression: 'eventId = :eid',
        ExpressionAttributeValues: { ':eid': eventId },
      }),
    );
    return (res.Items ?? []) as AssignmentRecord[];
  }

  // Unified listByEvent satisfies MemberStore when passed directly, while explicit adapters
  // below provide clean ISP views for MemberStore, ExclusionStore, and AssignmentStore.
  listByEvent(eventId: string): Promise<readonly MemberRecord[]> {
    return this.listMembersByEvent(eventId);
  }

  async sendNeutralUpdate(
    eventId: string,
    recipientSubs: readonly string[],
    message: string,
    createdAt: string,
  ): Promise<void> {
    if (!this.tables.notificationTable || recipientSubs.length === 0) {
      return;
    }
    await Promise.all(
      recipientSubs.map((recipientSub) =>
        this.doc.send(
          new PutCommand({
            TableName: this.tables.notificationTable,
            Item: {
              recipientSub,
              notificationId: this.ids.newId(),
              eventId,
              message,
              read: false,
              createdAt,
              updatedAt: createdAt,
              __typename: 'Notification',
            },
          }),
        ),
      ),
    );
  }

  async markCompleted(eventId: string, updatedAt: string): Promise<void> {
    await this.doc.send(
      new UpdateCommand({
        TableName: this.tables.eventTable,
        Key: { id: eventId },
        UpdateExpression: 'SET #status = :completed, updatedAt = :now',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':completed': 'COMPLETED', ':now': updatedAt },
      }),
    );
  }

  async listMessagesByThread(threadKey: string): Promise<readonly MessageRecord[]> {
    if (!this.tables.messageTable) return [];
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.tables.messageTable,
        KeyConditionExpression: 'threadKey = :tk',
        ExpressionAttributeValues: { ':tk': threadKey },
        ScanIndexForward: true,
      }),
    );
    return (res.Items ?? []) as MessageRecord[];
  }

  async putMessage(message: MessageRecord): Promise<void> {
    if (!this.tables.messageTable) return;
    await this.doc.send(
      new PutCommand({
        TableName: this.tables.messageTable,
        Item: { ...message, updatedAt: message.createdAt, __typename: 'Message' },
      }),
    );
  }

  async getCommitmentByEvent(eventId: string): Promise<DrawCommitmentRecord | null> {
    if (!this.tables.commitmentTable) return null;
    const res = await this.doc.send(
      new GetCommand({
        TableName: this.tables.commitmentTable,
        Key: { eventId },
      }),
    );
    return res.Item ? (res.Item as DrawCommitmentRecord) : null;
  }

  async putCommitment(record: DrawCommitmentRecord): Promise<void> {
    if (!this.tables.commitmentTable) return;
    await this.doc.send(
      new PutCommand({
        TableName: this.tables.commitmentTable,
        Item: { ...record, createdAt: record.updatedAt, __typename: 'DrawCommitment' },
      }),
    );
  }

  async checkAndConsume(key: string, maxRequests: number, windowSeconds: number): Promise<boolean> {
    if (!this.tables.rateLimitTable) {
      return true;
    }
    const nowSec = Math.floor(this.clock.now().getTime() / 1000);
    const bucket = Math.floor(nowSec / windowSeconds);
    const limitKey = `${key}#${String(bucket)}`;
    const ttlEpoch = (bucket + 2) * windowSeconds;

    try {
      await this.doc.send(
        new UpdateCommand({
          TableName: this.tables.rateLimitTable,
          Key: { limitKey },
          UpdateExpression:
            'SET #count = if_not_exists(#count, :zero) + :one, ttlEpoch = :ttl, updatedAt = :now',
          ConditionExpression: 'attribute_not_exists(#count) OR #count < :max',
          ExpressionAttributeNames: { '#count': 'count' },
          ExpressionAttributeValues: {
            ':zero': 0,
            ':one': 1,
            ':max': maxRequests,
            ':ttl': ttlEpoch,
            ':now': this.clock.now().toISOString(),
          },
        }),
      );
      return true;
    } catch (err) {
      if (isConditionalFailure(err)) {
        return false;
      }
      throw err;
    }
  }
}

export interface DynamoPortBundle {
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

export function createDynamoAdapters(
  tables: DynamoTableNames,
  ids: IdGenerator,
  clock: Clock,
  client?: DynamoDBClient,
): DynamoPortBundle {
  const store = new DynamoDataStore(tables, ids, clock, client);
  return {
    eventStore: store,
    memberStore: store,
    exclusionStore: {
      listByEvent: (eventId) => store.listExclusionsByEvent(eventId),
      putRule: (rule) => store.putRule(rule),
      deleteRule: (eventId, ruleKey) => store.deleteRule(eventId, ruleKey),
    },
    wishlistStore: store,
    assignmentStore: {
      getForGiver: (eventId, giverSub) => store.getForGiver(eventId, giverSub),
      listByEvent: (eventId) => store.listAssignmentsByEvent(eventId),
    },
    messageStore: {
      listByThread: (threadKey) => store.listMessagesByThread(threadKey),
      putMessage: (message) => store.putMessage(message),
    },
    commitmentStore: {
      getByEvent: (eventId) => store.getCommitmentByEvent(eventId),
      putCommitment: (record) => store.putCommitment(record),
    },
    notifier: store,
    rateLimiter: store,
  };
}

function isConditionalFailure(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name: string }).name === 'ConditionalCheckFailedException'
  );
}

function isTransactionConflict(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    ((err as { name: string }).name === 'TransactionCanceledException' ||
      (err as { name: string }).name === 'ConditionalCheckFailedException')
  );
}

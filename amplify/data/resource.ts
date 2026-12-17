/**
 * Amplify Gen 2 Data schema for Secret Santa, Sorted.
 * Enforces strict least-privilege authorization: Assignment, ExclusionRule, Member, and RateLimit
 * have zero direct client mutations/queries; Wishlist is owner-only; Event is member-read-only.
 */
import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { addExclusionFn } from '../functions/add-exclusion/resource';
import { createEventFn } from '../functions/create-event/resource';
import { drawEventFn } from '../functions/draw-event/resource';
import { getEventMembersFn } from '../functions/get-event-members/resource';
import { getGifteeWishlistFn } from '../functions/get-giftee-wishlist/resource';
import { getMyAssignmentFn } from '../functions/get-my-assignment/resource';
import { getSantaThreadFn } from '../functions/get-santa-thread/resource';
import { joinEventFn } from '../functions/join-event/resource';
import { leaveEventFn } from '../functions/leave-event/resource';
import { listExclusionsFn } from '../functions/list-exclusions/resource';
import { markGiftSentFn } from '../functions/mark-gift-sent/resource';
import { removeExclusionFn } from '../functions/remove-exclusion/resource';
import { revealCommitmentFn } from '../functions/reveal-commitment/resource';
import { sendSantaMessageFn } from '../functions/send-santa-message/resource';

const schema = a.schema({
  EventStatus: a.enum(['OPEN', 'DRAWN', 'COMPLETED']),
  PrivacyLevel: a.enum(['MINIMAL', 'BALANCED', 'FULL_REDRAW']),
  MemberStatus: a.enum(['ACTIVE', 'DROPPED']),

  Event: a
    .model({
      id: a.id().required(),
      name: a.string().required(),
      organizerSub: a.string().required(),
      budgetAmount: a.float().required(),
      currency: a.string().required(),
      exchangeDate: a.string().required(),
      status: a.ref('EventStatus').required(),
      inviteCode: a.string().required(),
      inviteExpiresAt: a.string().required(),
      defaultPrivacyLevel: a.ref('PrivacyLevel').required(),
      avoidMutualPairs: a.boolean().required(),
      memberSubs: a.string().array(),
      commitmentHash: a.string(),
    })
    .secondaryIndexes((index) => [index('inviteCode').name('byInviteCode')])
    .disableOperations(['create', 'update', 'delete'])
    .authorization((allow) => [
      allow.ownersDefinedIn('memberSubs').identityClaim('sub').to(['read']),
    ]),

  Member: a
    .model({
      eventId: a.id().required(),
      userSub: a.string().required(),
      displayName: a.string().required(),
      status: a.ref('MemberStatus').required(),
      giftSent: a.boolean().required(),
    })
    .identifier(['eventId', 'userSub'])
    .disableOperations(['queries', 'mutations', 'subscriptions'])
    .authorization((allow) => [allow.group('INTERNAL_LAMBDA_ONLY')]),

  Wishlist: a
    .model({
      eventId: a.id().required(),
      ownerSub: a.string().required(),
      items: a.string().required(),
      shippingNote: a.string(),
    })
    .identifier(['eventId', 'ownerSub'])
    .authorization((allow) => [
      allow
        .ownerDefinedIn('ownerSub')
        .identityClaim('sub')
        .to(['create', 'read', 'update', 'delete']),
    ]),

  ExclusionRule: a
    .model({
      eventId: a.id().required(),
      ruleKey: a.string().required(),
      organizerSub: a.string().required(),
      memberA: a.string().required(),
      memberB: a.string().required(),
    })
    .identifier(['eventId', 'ruleKey'])
    .disableOperations(['queries', 'mutations', 'subscriptions'])
    .authorization((allow) => [allow.group('INTERNAL_LAMBDA_ONLY')]),

  Assignment: a
    .model({
      eventId: a.id().required(),
      giverSub: a.string().required(),
      receiverSub: a.string().required(),
    })
    .identifier(['eventId', 'giverSub'])
    .disableOperations(['queries', 'mutations', 'subscriptions'])
    .authorization((allow) => [allow.group('INTERNAL_LAMBDA_ONLY')]),

  Notification: a
    .model({
      recipientSub: a.string().required(),
      notificationId: a.id().required(),
      eventId: a.id().required(),
      message: a.string().required(),
      read: a.boolean().required(),
      createdAt: a.string().required(),
    })
    .identifier(['recipientSub', 'notificationId'])
    .disableOperations(['create', 'delete'])
    .authorization((allow) => [
      allow.ownerDefinedIn('recipientSub').identityClaim('sub').to(['read', 'update']),
    ]),

  RateLimit: a
    .model({
      limitKey: a.string().required(),
      count: a.integer().required(),
      ttlEpoch: a.integer().required(),
    })
    .identifier(['limitKey'])
    .disableOperations(['queries', 'mutations', 'subscriptions'])
    .authorization((allow) => [allow.group('INTERNAL_LAMBDA_ONLY')]),

  Message: a
    .model({
      threadKey: a.string().required(),
      messageId: a.id().required(),
      eventId: a.id().required(),
      senderRole: a.enum(['SANTA', 'GIFTEE']),
      body: a.string().required(),
      createdAt: a.string().required(),
    })
    .identifier(['threadKey', 'messageId'])
    .disableOperations(['queries', 'mutations', 'subscriptions'])
    .authorization((allow) => [allow.group('INTERNAL_LAMBDA_ONLY')]),

  DrawCommitment: a
    .model({
      eventId: a.id().required(),
      commitmentHash: a.string().required(),
      salt: a.string().required(),
      canonicalJson: a.string().required(),
    })
    .identifier(['eventId'])
    .disableOperations(['queries', 'mutations', 'subscriptions'])
    .authorization((allow) => [allow.group('INTERNAL_LAMBDA_ONLY')]),

  CreateEventResponse: a.customType({
    ok: a.boolean().required(),
    eventId: a.string(),
    inviteCode: a.string(),
    inviteExpiresAt: a.string(),
    status: a.string(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  JoinEventResponse: a.customType({
    ok: a.boolean().required(),
    eventId: a.string(),
    eventName: a.string(),
    alreadyJoined: a.boolean(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  MemberSummary: a.customType({
    userSub: a.string().required(),
    displayName: a.string().required(),
    status: a.string().required(),
  }),

  GetEventMembersResponse: a.customType({
    ok: a.boolean().required(),
    members: a.ref('MemberSummary').array(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  ExclusionRuleItem: a.customType({
    eventId: a.string().required(),
    ruleKey: a.string().required(),
    memberA: a.string().required(),
    memberB: a.string().required(),
  }),

  ListExclusionsResponse: a.customType({
    ok: a.boolean().required(),
    rules: a.ref('ExclusionRuleItem').array(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  ExclusionMutationResponse: a.customType({
    ok: a.boolean().required(),
    rule: a.ref('ExclusionRuleItem'),
    deleted: a.boolean(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  DrawEventResponse: a.customType({
    ok: a.boolean().required(),
    infeasible: a.boolean(),
    drawnCount: a.integer(),
    mutualPairsAvoided: a.boolean(),
    commitmentHash: a.string(),
    explanation: a.string(),
    offendingGivers: a.string().array(),
    allowedReceivers: a.string().array(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  MyAssignmentResponse: a.customType({
    ok: a.boolean().required(),
    drawn: a.boolean(),
    receiverSub: a.string(),
    receiverDisplayName: a.string(),
    giftSent: a.boolean(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  WishlistItemView: a.customType({
    title: a.string().required(),
    url: a.string(),
    approxPrice: a.float(),
    note: a.string(),
  }),

  GifteeWishlistResponse: a.customType({
    ok: a.boolean().required(),
    receiverDisplayName: a.string(),
    items: a.ref('WishlistItemView').array(),
    shippingNote: a.string(),
    updatedAt: a.string(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  MarkGiftSentResponse: a.customType({
    ok: a.boolean().required(),
    giftSent: a.boolean(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  LeaveEventResponse: a.customType({
    ok: a.boolean().required(),
    left: a.boolean(),
    repaired: a.boolean(),
    infeasible: a.boolean(),
    privacyLevel: a.string(),
    changedCount: a.integer(),
    explanation: a.string(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  SantaMessageItem: a.customType({
    messageId: a.string().required(),
    senderRole: a.string().required(),
    body: a.string().required(),
    createdAt: a.string().required(),
  }),

  SendSantaMessageResponse: a.customType({
    ok: a.boolean().required(),
    message: a.ref('SantaMessageItem'),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  GetSantaThreadResponse: a.customType({
    ok: a.boolean().required(),
    counterpartLabel: a.string(),
    messages: a.ref('SantaMessageItem').array(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  RevealCommitmentResponse: a.customType({
    ok: a.boolean().required(),
    commitmentHash: a.string(),
    salt: a.string(),
    canonicalJson: a.string(),
    errorCode: a.string(),
    errorMessage: a.string(),
  }),

  createEvent: a
    .mutation()
    .arguments({
      name: a.string().required(),
      budgetAmount: a.float().required(),
      currency: a.string().required(),
      exchangeDate: a.string().required(),
      defaultPrivacyLevel: a.string(),
      avoidMutualPairs: a.boolean(),
      displayName: a.string().required(),
    })
    .returns(a.ref('CreateEventResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(createEventFn)),

  joinEvent: a
    .mutation()
    .arguments({
      inviteCode: a.string().required(),
      displayName: a.string().required(),
    })
    .returns(a.ref('JoinEventResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(joinEventFn)),

  getEventMembers: a
    .query()
    .arguments({
      eventId: a.string().required(),
    })
    .returns(a.ref('GetEventMembersResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(getEventMembersFn)),

  listExclusions: a
    .query()
    .arguments({
      eventId: a.string().required(),
    })
    .returns(a.ref('ListExclusionsResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(listExclusionsFn)),

  addExclusion: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
      memberA: a.string().required(),
      memberB: a.string().required(),
    })
    .returns(a.ref('ExclusionMutationResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(addExclusionFn)),

  removeExclusion: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
      ruleKey: a.string().required(),
    })
    .returns(a.ref('ExclusionMutationResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(removeExclusionFn)),

  drawEvent: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
    })
    .returns(a.ref('DrawEventResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(drawEventFn)),

  getMyAssignment: a
    .query()
    .arguments({
      eventId: a.string().required(),
    })
    .returns(a.ref('MyAssignmentResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(getMyAssignmentFn)),

  getGifteeWishlist: a
    .query()
    .arguments({
      eventId: a.string().required(),
    })
    .returns(a.ref('GifteeWishlistResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(getGifteeWishlistFn)),

  markGiftSent: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
      giftSent: a.boolean().required(),
    })
    .returns(a.ref('MarkGiftSentResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(markGiftSentFn)),

  leaveEvent: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
      deleteWishlist: a.boolean(),
    })
    .returns(a.ref('LeaveEventResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(leaveEventFn)),

  sendSantaMessage: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
      role: a.string().required(),
      body: a.string().required(),
    })
    .returns(a.ref('SendSantaMessageResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(sendSantaMessageFn)),

  getSantaThread: a
    .query()
    .arguments({
      eventId: a.string().required(),
      role: a.string().required(),
    })
    .returns(a.ref('GetSantaThreadResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(getSantaThreadFn)),

  revealCommitment: a
    .mutation()
    .arguments({
      eventId: a.string().required(),
    })
    .returns(a.ref('RevealCommitmentResponse'))
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(revealCommitmentFn)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});

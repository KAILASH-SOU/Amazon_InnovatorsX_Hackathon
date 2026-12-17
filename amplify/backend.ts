/**
 * Root Amplify Gen 2 backend wiring auth, data, functions, table env vars, and least-privilege IAM policies.
 * Each Lambda receives only the exact DynamoDB actions and tables required for its single responsibility.
 */
import { defineBackend } from '@aws-amplify/backend';
import * as iam from 'aws-cdk-lib/aws-iam';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { addExclusionFn } from './functions/add-exclusion/resource';
import { createEventFn } from './functions/create-event/resource';
import { drawEventFn } from './functions/draw-event/resource';
import { getEventMembersFn } from './functions/get-event-members/resource';
import { getGifteeWishlistFn } from './functions/get-giftee-wishlist/resource';
import { getMyAssignmentFn } from './functions/get-my-assignment/resource';
import { getSantaThreadFn } from './functions/get-santa-thread/resource';
import { joinEventFn } from './functions/join-event/resource';
import { leaveEventFn } from './functions/leave-event/resource';
import { listExclusionsFn } from './functions/list-exclusions/resource';
import { markGiftSentFn } from './functions/mark-gift-sent/resource';
import { removeExclusionFn } from './functions/remove-exclusion/resource';
import { revealCommitmentFn } from './functions/reveal-commitment/resource';
import { sendSantaMessageFn } from './functions/send-santa-message/resource';

const backend = defineBackend({
  auth,
  data,
  createEventFn,
  joinEventFn,
  getEventMembersFn,
  listExclusionsFn,
  addExclusionFn,
  removeExclusionFn,
  drawEventFn,
  getMyAssignmentFn,
  getGifteeWishlistFn,
  markGiftSentFn,
  leaveEventFn,
  sendSantaMessageFn,
  getSantaThreadFn,
  revealCommitmentFn,
});

const tables = backend.data.resources.tables;
const eventTable = tables['Event'];
const memberTable = tables['Member'];
const wishlistTable = tables['Wishlist'];
const exclusionTable = tables['ExclusionRule'];
const assignmentTable = tables['Assignment'];
const notificationTable = tables['Notification'];
const messageTable = tables['Message'];
const commitmentTable = tables['DrawCommitment'];
const rateLimitTable = tables['RateLimit'];

if (
  !eventTable ||
  !memberTable ||
  !wishlistTable ||
  !exclusionTable ||
  !assignmentTable ||
  !notificationTable ||
  !messageTable ||
  !commitmentTable ||
  !rateLimitTable
) {
  throw new Error('Missing expected DynamoDB table resource from Amplify Data.');
}

const tableEnv: Record<string, string> = {
  EVENT_TABLE_NAME: eventTable.tableName,
  MEMBER_TABLE_NAME: memberTable.tableName,
  WISHLIST_TABLE_NAME: wishlistTable.tableName,
  EXCLUSION_TABLE_NAME: exclusionTable.tableName,
  ASSIGNMENT_TABLE_NAME: assignmentTable.tableName,
  NOTIFICATION_TABLE_NAME: notificationTable.tableName,
  MESSAGE_TABLE_NAME: messageTable.tableName,
  COMMITMENT_TABLE_NAME: commitmentTable.tableName,
  RATE_LIMIT_TABLE_NAME: rateLimitTable.tableName,
};

const allFunctions = [
  backend.createEventFn,
  backend.joinEventFn,
  backend.getEventMembersFn,
  backend.listExclusionsFn,
  backend.addExclusionFn,
  backend.removeExclusionFn,
  backend.drawEventFn,
  backend.getMyAssignmentFn,
  backend.getGifteeWishlistFn,
  backend.markGiftSentFn,
  backend.leaveEventFn,
  backend.sendSantaMessageFn,
  backend.getSantaThreadFn,
  backend.revealCommitmentFn,
];

for (const fn of allFunctions) {
  for (const [key, value] of Object.entries(tableEnv)) {
    fn.addEnvironment(key, value);
  }
}

function grantPolicy(
  fn: (typeof allFunctions)[number],
  sid: string,
  actions: string[],
  resources: string[],
): void {
  fn.resources.lambda.addToRolePolicy(
    new iam.PolicyStatement({
      sid,
      actions,
      resources,
    }),
  );
}

const rateLimitCfnTable = backend.data.resources.cfnResources.amplifyDynamoDbTables['RateLimit'];
if (rateLimitCfnTable) {
  rateLimitCfnTable.timeToLiveAttribute = { enabled: true, attributeName: 'ttlEpoch' };
}

// Least-privilege IAM per Lambda:
// 1. createEvent: PutItem on Event & Member + RateLimit
grantPolicy(
  backend.createEventFn,
  'CreateEventTables',
  ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
  [eventTable.tableArn, memberTable.tableArn, rateLimitTable.tableArn],
);

// 2. joinEvent: Query Event byInviteCode, Get/Put Member, Update Event.memberSubs, RateLimit
grantPolicy(
  backend.joinEventFn,
  'JoinEventTables',
  ['dynamodb:Query', 'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
  [
    eventTable.tableArn,
    `${eventTable.tableArn}/index/byInviteCode`,
    memberTable.tableArn,
    rateLimitTable.tableArn,
  ],
);

// 3. getEventMembers: Get Event & Member, Query Member
grantPolicy(
  backend.getEventMembersFn,
  'ReadEventMembers',
  ['dynamodb:GetItem', 'dynamodb:Query'],
  [eventTable.tableArn, memberTable.tableArn],
);

// 4. Exclusion management (organizer-only)
grantPolicy(
  backend.listExclusionsFn,
  'ListExclusions',
  ['dynamodb:GetItem', 'dynamodb:Query'],
  [eventTable.tableArn, exclusionTable.tableArn],
);
grantPolicy(
  backend.addExclusionFn,
  'AddExclusion',
  ['dynamodb:GetItem', 'dynamodb:PutItem'],
  [eventTable.tableArn, memberTable.tableArn, exclusionTable.tableArn],
);
grantPolicy(
  backend.removeExclusionFn,
  'RemoveExclusion',
  ['dynamodb:GetItem', 'dynamodb:DeleteItem'],
  [eventTable.tableArn, exclusionTable.tableArn],
);

// 5. drawEvent: Conditional Event update + atomic Assignment puts + Commitment put
grantPolicy(
  backend.drawEventFn,
  'DrawEventAtomic',
  ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:PutItem'],
  [
    eventTable.tableArn,
    memberTable.tableArn,
    exclusionTable.tableArn,
    assignmentTable.tableArn,
    commitmentTable.tableArn,
    rateLimitTable.tableArn,
  ],
);

// 6. getMyAssignment: GetItem ONLY on Assignment (never Query/Scan!)
grantPolicy(
  backend.getMyAssignmentFn,
  'RevealOwnAssignmentOnly',
  ['dynamodb:GetItem'],
  [eventTable.tableArn, memberTable.tableArn, assignmentTable.tableArn],
);

// 7. getGifteeWishlist: GetItem ONLY on Assignment & Wishlist
grantPolicy(
  backend.getGifteeWishlistFn,
  'ReadAssignedGifteeWishlist',
  ['dynamodb:GetItem'],
  [eventTable.tableArn, memberTable.tableArn, assignmentTable.tableArn, wishlistTable.tableArn],
);

// 8. markGiftSent: Get Event/Member + Update own Member.giftSent
grantPolicy(
  backend.markGiftSentFn,
  'MarkOwnGiftSent',
  ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
  [eventTable.tableArn, memberTable.tableArn],
);

// 9. leaveEvent: Atomic dropout repair + optional wishlist deletion + neutral notifications
grantPolicy(
  backend.leaveEventFn,
  'LeaveAndRepairEvent',
  [
    'dynamodb:GetItem',
    'dynamodb:Query',
    'dynamodb:UpdateItem',
    'dynamodb:PutItem',
    'dynamodb:DeleteItem',
  ],
  [
    eventTable.tableArn,
    memberTable.tableArn,
    exclusionTable.tableArn,
    assignmentTable.tableArn,
    wishlistTable.tableArn,
    notificationTable.tableArn,
    commitmentTable.tableArn,
  ],
);

// 10. Anonymous Santa <-> Giftee Q&A
grantPolicy(
  backend.sendSantaMessageFn,
  'SendSantaMessage',
  ['dynamodb:GetItem', 'dynamodb:Query', 'dynamodb:PutItem', 'dynamodb:UpdateItem'],
  [
    eventTable.tableArn,
    memberTable.tableArn,
    assignmentTable.tableArn,
    messageTable.tableArn,
    rateLimitTable.tableArn,
  ],
);
grantPolicy(
  backend.getSantaThreadFn,
  'ReadSantaThread',
  ['dynamodb:GetItem', 'dynamodb:Query'],
  [eventTable.tableArn, memberTable.tableArn, assignmentTable.tableArn, messageTable.tableArn],
);

// 11. Commit-and-reveal verification
grantPolicy(
  backend.revealCommitmentFn,
  'RevealCommitment',
  ['dynamodb:GetItem', 'dynamodb:UpdateItem'],
  [eventTable.tableArn, memberTable.tableArn, commitmentTable.tableArn],
);

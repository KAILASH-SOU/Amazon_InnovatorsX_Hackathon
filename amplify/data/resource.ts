/**
 * Baseline Amplify Data schema for Phase 2 hello-world deployment.
 * Full Event, Member, Wishlist, ExclusionRule, and Assignment models are wired in Phase 4.
 */
import { type ClientSchema, a, defineData } from '@aws-amplify/backend';

const schema = a.schema({
  HealthCheck: a
    .model({
      label: a.string().required(),
    })
    .authorization((allow) => [allow.owner()]),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});

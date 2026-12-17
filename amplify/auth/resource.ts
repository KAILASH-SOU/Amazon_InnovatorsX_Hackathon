/**
 * Defines Amazon Cognito email-based authentication for Secret Santa, Sorted.
 * Keeping auth isolated here lets Amplify Gen 2 provision User Pools cleanly from Phase 2 onward.
 */
import { defineAuth } from '@aws-amplify/backend';

export const auth = defineAuth({
  loginWith: {
    email: true,
  },
});

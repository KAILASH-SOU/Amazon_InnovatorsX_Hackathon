/**
 * Root Amplify Gen 2 backend entry point wiring auth and data resources.
 * Lambda functions and least-privilege DynamoDB IAM grants are added here in Phase 4+.
 */
import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';

defineBackend({
  auth,
  data,
});

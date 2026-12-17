/**
 * Lambda definition for revealing the SHA-256 draw commitment salt on exchange completion.
 */
import { defineFunction } from '@aws-amplify/backend';

export const revealCommitmentFn = defineFunction({
  name: 'reveal-commitment',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

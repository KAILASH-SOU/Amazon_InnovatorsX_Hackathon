/**
 * Lambda definition for organizer-only deletion of exclusion rules.
 */
import { defineFunction } from '@aws-amplify/backend';

export const removeExclusionFn = defineFunction({
  name: 'remove-exclusion',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

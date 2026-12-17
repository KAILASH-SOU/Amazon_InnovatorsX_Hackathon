/**
 * Lambda definition for organizer-only creation of exclusion rules.
 */
import { defineFunction } from '@aws-amplify/backend';

export const addExclusionFn = defineFunction({
  name: 'add-exclusion',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

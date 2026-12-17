/**
 * Lambda definition for organizer-only listing of exclusion rules.
 */
import { defineFunction } from '@aws-amplify/backend';

export const listExclusionsFn = defineFunction({
  name: 'list-exclusions',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

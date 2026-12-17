/**
 * Lambda definition for retrieving only the caller's own Secret Santa assignment.
 */
import { defineFunction } from '@aws-amplify/backend';

export const getMyAssignmentFn = defineFunction({
  name: 'get-my-assignment',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

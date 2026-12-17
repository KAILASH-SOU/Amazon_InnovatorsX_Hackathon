/**
 * Lambda definition for reading member display names scoped to event participants.
 */
import { defineFunction } from '@aws-amplify/backend';

export const getEventMembersFn = defineFunction({
  name: 'get-event-members',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

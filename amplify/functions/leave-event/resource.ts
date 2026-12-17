/**
 * Lambda definition for leaving an event, deleting personal data, and triggering atomic dropout repair.
 */
import { defineFunction } from '@aws-amplify/backend';

export const leaveEventFn = defineFunction({
  name: 'leave-event',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

/**
 * Lambda definition for joining an event via invite code.
 */
import { defineFunction } from '@aws-amplify/backend';

export const joinEventFn = defineFunction({
  name: 'join-event',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

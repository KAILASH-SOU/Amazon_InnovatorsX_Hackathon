/**
 * Lambda definition for creating a Secret Santa event with a crypto-random invite link.
 */
import { defineFunction } from '@aws-amplify/backend';

export const createEventFn = defineFunction({
  name: 'create-event',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

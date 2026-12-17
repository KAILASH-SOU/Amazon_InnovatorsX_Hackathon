/**
 * Lambda definition for reading an anonymous Santa <-> Giftee message thread.
 */
import { defineFunction } from '@aws-amplify/backend';

export const getSantaThreadFn = defineFunction({
  name: 'get-santa-thread',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

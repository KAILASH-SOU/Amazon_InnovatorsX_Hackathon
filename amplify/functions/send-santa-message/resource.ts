/**
 * Lambda definition for sending anonymous Santa <-> Giftee messages.
 */
import { defineFunction } from '@aws-amplify/backend';

export const sendSantaMessageFn = defineFunction({
  name: 'send-santa-message',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

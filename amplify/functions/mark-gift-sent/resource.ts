/**
 * Lambda definition for toggling the caller's gift-sent status after the draw.
 */
import { defineFunction } from '@aws-amplify/backend';

export const markGiftSentFn = defineFunction({
  name: 'mark-gift-sent',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

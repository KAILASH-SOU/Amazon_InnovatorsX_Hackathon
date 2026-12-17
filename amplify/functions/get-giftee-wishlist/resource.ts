/**
 * Lambda definition for reading the caller's assigned giftee's private wishlist.
 */
import { defineFunction } from '@aws-amplify/backend';

export const getGifteeWishlistFn = defineFunction({
  name: 'get-giftee-wishlist',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

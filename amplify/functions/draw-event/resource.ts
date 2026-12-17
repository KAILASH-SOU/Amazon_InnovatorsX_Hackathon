/**
 * Lambda definition for running the single-use bipartite draw and atomic DynamoDB write.
 */
import { defineFunction } from '@aws-amplify/backend';

export const drawEventFn = defineFunction({
  name: 'draw-event',
  entry: './handler.ts',
  resourceGroupName: 'data',
});

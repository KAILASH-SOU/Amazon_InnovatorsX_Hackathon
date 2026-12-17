/**
 * Thin AppSync Lambda handler for getGifteeWishlist.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { RevealService } from '../_shared/services/revealService';

type Handler = Schema['getGifteeWishlist']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new RevealService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.assignmentStore,
      runtime.ports.wishlistStore,
      runtime.clock,
      runtime.logger,
    );
    const res = await service.getGifteeWishlist(callerSub, event.arguments);
    return {
      ok: true,
      receiverDisplayName: res.receiverDisplayName,
      items: [...res.items],
      shippingNote: res.shippingNote,
      updatedAt: res.updatedAt,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'getGifteeWishlist');
  }
};

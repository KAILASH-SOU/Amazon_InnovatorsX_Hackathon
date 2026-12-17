/**
 * Thin AppSync Lambda handler for markGiftSent.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { RevealService } from '../_shared/services/revealService';

type Handler = Schema['markGiftSent']['functionHandler'];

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
    const res = await service.markGiftSent(
      callerSub,
      { eventId: event.arguments.eventId },
      event.arguments.giftSent,
    );
    return {
      ok: true,
      giftSent: res.giftSent,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'markGiftSent');
  }
};

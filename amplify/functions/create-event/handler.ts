/**
 * Thin AppSync Lambda handler for createEvent.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { EventService } from '../_shared/services/eventService';

type Handler = Schema['createEvent']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new EventService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ids,
      runtime.clock,
      runtime.logger,
      undefined,
      runtime.ports.rateLimiter,
    );
    const created = await service.createEvent(callerSub, event.arguments);
    return {
      ok: true,
      eventId: created.eventId,
      inviteCode: created.inviteCode,
      inviteExpiresAt: created.inviteExpiresAt,
      status: created.status,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'createEvent');
  }
};

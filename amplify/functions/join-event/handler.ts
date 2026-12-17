/**
 * Thin AppSync Lambda handler for joinEvent.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { JoinService } from '../_shared/services/joinService';

type Handler = Schema['joinEvent']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new JoinService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.rateLimiter,
      runtime.clock,
      runtime.logger,
    );
    const joined = await service.joinEvent(callerSub, event.arguments);
    return {
      ok: true,
      eventId: joined.eventId,
      eventName: joined.eventName,
      alreadyJoined: joined.alreadyJoined,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'joinEvent');
  }
};

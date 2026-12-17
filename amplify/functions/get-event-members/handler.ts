/**
 * Thin AppSync Lambda handler for getEventMembers.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { EventService } from '../_shared/services/eventService';

type Handler = Schema['getEventMembers']['functionHandler'];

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
    );
    const members = await service.getEventMembers(callerSub, event.arguments);
    return {
      ok: true,
      members: [...members],
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'getEventMembers');
  }
};

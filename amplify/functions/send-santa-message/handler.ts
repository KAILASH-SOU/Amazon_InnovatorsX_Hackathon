/**
 * Thin AppSync Lambda handler for sendSantaMessage.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { MessageService } from '../_shared/services/messageService';

type Handler = Schema['sendSantaMessage']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new MessageService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.assignmentStore,
      runtime.ports.messageStore,
      runtime.ids,
      runtime.clock,
      runtime.logger,
      runtime.ports.rateLimiter,
    );
    const message = await service.sendMessage(callerSub, event.arguments);
    return {
      ok: true,
      message,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'sendSantaMessage');
  }
};

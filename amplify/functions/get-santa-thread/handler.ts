/**
 * Thin AppSync Lambda handler for getSantaThread.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { MessageService } from '../_shared/services/messageService';

type Handler = Schema['getSantaThread']['functionHandler'];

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
    );
    const thread = await service.getThread(callerSub, event.arguments);
    return {
      ok: true,
      counterpartLabel: thread.counterpartLabel,
      messages: [...thread.messages],
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'getSantaThread');
  }
};

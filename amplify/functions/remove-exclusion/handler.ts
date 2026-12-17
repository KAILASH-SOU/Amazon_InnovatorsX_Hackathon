/**
 * Thin AppSync Lambda handler for organizer-only removeExclusion.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { ExclusionService } from '../_shared/services/exclusionService';

type Handler = Schema['removeExclusion']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new ExclusionService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.exclusionStore,
      runtime.clock,
      runtime.logger,
    );
    const result = await service.removeRule(callerSub, event.arguments);
    return {
      ok: true,
      deleted: result.deleted,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'removeExclusion');
  }
};

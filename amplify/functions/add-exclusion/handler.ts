/**
 * Thin AppSync Lambda handler for organizer-only addExclusion.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { ExclusionService } from '../_shared/services/exclusionService';

type Handler = Schema['addExclusion']['functionHandler'];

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
    const rule = await service.addRule(callerSub, event.arguments);
    return {
      ok: true,
      rule: {
        eventId: rule.eventId,
        ruleKey: rule.ruleKey,
        memberA: rule.memberA,
        memberB: rule.memberB,
      },
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'addExclusion');
  }
};

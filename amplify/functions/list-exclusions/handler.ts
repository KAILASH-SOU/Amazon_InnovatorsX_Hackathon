/**
 * Thin AppSync Lambda handler for organizer-only listExclusions.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { ExclusionService } from '../_shared/services/exclusionService';

type Handler = Schema['listExclusions']['functionHandler'];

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
    const rules = await service.listRules(callerSub, event.arguments);
    return {
      ok: true,
      rules: rules.map((r) => ({
        eventId: r.eventId,
        ruleKey: r.ruleKey,
        memberA: r.memberA,
        memberB: r.memberB,
      })),
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'listExclusions');
  }
};

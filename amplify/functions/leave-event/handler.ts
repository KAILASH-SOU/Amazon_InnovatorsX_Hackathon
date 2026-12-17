/**
 * Thin AppSync Lambda handler for leaveEvent.
 * Uses CryptoRandomSource and never exposes who changed or any assignments.
 */
import { CryptoRandomSource } from '../../../lib/draw-engine';
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { RepairService } from '../_shared/services/repairService';

type Handler = Schema['leaveEvent']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new RepairService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.exclusionStore,
      runtime.ports.assignmentStore,
      new CryptoRandomSource(),
      runtime.ids,
      runtime.clock,
      runtime.logger,
      runtime.ports.commitmentStore,
    );
    const res = await service.leaveEvent(callerSub, event.arguments);
    return {
      ok: true,
      left: res.left,
      repaired: res.repaired,
      infeasible: res.infeasible,
      privacyLevel: res.privacyLevel,
      changedCount: res.changedCount,
      explanation: res.explanation,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'leaveEvent');
  }
};

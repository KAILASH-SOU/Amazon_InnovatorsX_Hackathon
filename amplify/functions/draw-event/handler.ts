/**
 * Thin AppSync Lambda handler for drawEvent.
 * Uses CryptoRandomSource and never returns assignments.
 */
import { CryptoRandomSource } from '../../../lib/draw-engine';
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { DrawService } from '../_shared/services/drawService';

type Handler = Schema['drawEvent']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new DrawService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.exclusionStore,
      runtime.ports.rateLimiter,
      new CryptoRandomSource(),
      runtime.clock,
      runtime.logger,
      undefined,
      runtime.ports.commitmentStore,
      runtime.ids,
    );
    const result = await service.drawEvent(callerSub, event.arguments);
    if (!result.ok) {
      return {
        ok: false,
        infeasible: true,
        explanation: result.explanation,
        offendingGivers: [...result.offendingGivers],
        allowedReceivers: [...result.allowedReceivers],
      };
    }
    return {
      ok: true,
      infeasible: false,
      drawnCount: result.drawnCount,
      mutualPairsAvoided: result.mutualPairsAvoided,
      commitmentHash: result.commitmentHash,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'drawEvent');
  }
};

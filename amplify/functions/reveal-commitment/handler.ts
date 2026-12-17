/**
 * Thin AppSync Lambda handler for revealCommitment.
 */
import type { Schema } from '../../data/resource';
import {
  extractCallerSub,
  formatErrorResponse,
  getHandlerRuntime,
} from '../_shared/handlerFactory';
import { CommitmentService } from '../_shared/services/commitmentService';

type Handler = Schema['revealCommitment']['functionHandler'];

export const handler: Handler = async (event) => {
  const runtime = getHandlerRuntime();
  try {
    const callerSub = extractCallerSub(event.identity);
    const service = new CommitmentService(
      runtime.ports.eventStore,
      runtime.ports.memberStore,
      runtime.ports.commitmentStore,
      runtime.clock,
      runtime.logger,
    );
    const res = await service.revealCommitment(callerSub, event.arguments);
    return {
      ok: true,
      commitmentHash: res.commitmentHash,
      salt: res.salt,
      canonicalJson: res.canonicalJson,
    };
  } catch (err) {
    return formatErrorResponse(err, runtime.logger, 'revealCommitment');
  }
};

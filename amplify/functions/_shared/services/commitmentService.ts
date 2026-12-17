/**
 * Cryptographic commit-and-reveal service proving draws were never altered after creation.
 * Computes SHA-256(salt + ':' + canonicalAssignmentsJson) at draw/repair time and reveals
 * the salt only when the organizer finalizes/completes the exchange.
 */
import { createHash } from 'node:crypto';
import { DomainError } from '../errors';
import { eventIdInputSchema } from '../validation';
import type {
  AssignmentRecord,
  Clock,
  CommitmentStore,
  DrawCommitmentRecord,
  EventStore,
  MemberStore,
} from '../ports';
import type { StructuredLogger } from '../logger';

export interface CanonicalAssignmentEntry {
  readonly giverName: string;
  readonly giverSub: string;
  readonly receiverName: string;
  readonly receiverSub: string;
}

export interface RevealCommitmentResult {
  readonly commitmentHash: string;
  readonly salt: string;
  readonly canonicalJson: string;
}

export function buildDrawCommitment(
  eventId: string,
  assignments: readonly AssignmentRecord[],
  displayNameBySub: ReadonlyMap<string, string>,
  salt: string,
  updatedAt: string,
): DrawCommitmentRecord {
  const canonicalEntries: CanonicalAssignmentEntry[] = [...assignments]
    .sort((a, b) => a.giverSub.localeCompare(b.giverSub))
    .map((a) => ({
      giverName: displayNameBySub.get(a.giverSub) ?? a.giverSub,
      giverSub: a.giverSub,
      receiverName: displayNameBySub.get(a.receiverSub) ?? a.receiverSub,
      receiverSub: a.receiverSub,
    }));
  const canonicalJson = JSON.stringify(canonicalEntries);
  const commitmentHash = createHash('sha256').update(`${salt}:${canonicalJson}`).digest('hex');

  return {
    eventId,
    commitmentHash,
    salt,
    canonicalJson,
    updatedAt,
  };
}

export class CommitmentService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly commitments: CommitmentStore,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
  ) {}

  async revealCommitment(callerSub: string, rawInput: unknown): Promise<RevealCommitmentResult> {
    const parsed = eventIdInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError('VALIDATION_ERROR', 'Valid eventId is required.');
    }

    const event = await this.events.getById(parsed.data.eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }
    if (event.status === 'OPEN') {
      throw new DomainError('CONFLICT', 'Draw has not run yet.');
    }

    if (event.status === 'DRAWN') {
      if (event.organizerSub !== callerSub) {
        throw new DomainError(
          'FORBIDDEN',
          'Only the organizer can publish the final reveal verification.',
        );
      }
      await this.events.markCompleted(event.id, this.clock.now().toISOString());
    } else {
      const callerMember = await this.members.getByEventAndUser(event.id, callerSub);
      if (!callerMember && event.organizerSub !== callerSub) {
        throw new DomainError('FORBIDDEN', 'Only event participants can view verification.');
      }
    }

    const record = await this.commitments.getByEvent(event.id);
    if (!record) {
      throw new DomainError('NOT_FOUND', 'No cryptographic commitment found for this event.');
    }

    this.logger.info('commitment.revealed', { eventId: event.id });
    return {
      commitmentHash: record.commitmentHash,
      salt: record.salt,
      canonicalJson: record.canonicalJson,
    };
  }
}

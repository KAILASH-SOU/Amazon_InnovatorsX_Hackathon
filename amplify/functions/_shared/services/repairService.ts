/**
 * Handles participant dropout and atomic assignment repair across MINIMAL, BALANCED, and FULL_REDRAW
 * privacy levels. Emits only neutral notifications and never exposes changed giver identities.
 */
import {
  ExclusionConstraint,
  repairAfterDropout,
  type PrivacyLevel,
  type RandomSource,
} from '../../../../lib/draw-engine';
import { DomainError } from '../errors';
import { leaveEventInputSchema } from '../validation';
import type {
  AssignmentRecord,
  AssignmentStore,
  Clock,
  CommitmentStore,
  EventStore,
  ExclusionStore,
  IdGenerator,
  MemberStore,
  NotificationRecord,
} from '../ports';
import type { StructuredLogger } from '../logger';
import { buildDrawCommitment } from './commitmentService';

export const NEUTRAL_REPAIR_NOTICE = 'Your assignment was updated.';
export const NEUTRAL_INFEASIBLE_ORGANIZER_NOTICE =
  'A participant left and remaining exclusions prevent automatic repair.';

export interface LeaveEventResult {
  readonly ok: true;
  readonly left: true;
  readonly repaired: boolean;
  readonly infeasible: boolean;
  readonly privacyLevel?: PrivacyLevel;
  readonly changedCount: number;
  readonly explanation?: string;
}

export class RepairService {
  constructor(
    private readonly events: EventStore,
    private readonly members: MemberStore,
    private readonly exclusions: ExclusionStore,
    private readonly assignments: AssignmentStore,
    private readonly rng: RandomSource,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly logger: StructuredLogger,
    private readonly commitments?: CommitmentStore,
  ) {}

  async leaveEvent(callerSub: string, rawInput: unknown): Promise<LeaveEventResult> {
    const parsed = leaveEventInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Valid eventId is required.',
      );
    }

    const { eventId, deleteWishlist } = parsed.data;
    const event = await this.events.getById(eventId);
    if (!event) {
      throw new DomainError('NOT_FOUND', 'Event not found.');
    }

    const callerMember = await this.members.getByEventAndUser(eventId, callerSub);
    if (!callerMember || callerMember.status !== 'ACTIVE') {
      throw new DomainError('FORBIDDEN', 'You are not an active participant in this event.');
    }

    const nowIso = this.clock.now().toISOString();
    const nextMemberSubs = event.memberSubs.filter((sub) => sub !== callerSub);

    if (event.status === 'OPEN') {
      await this.events.commitRepair({
        eventId,
        dropoutSub: callerSub,
        nextMemberSubs,
        nextAssignments: [],
        deleteDropoutWishlist: deleteWishlist,
        notifications: [],
        updatedAt: nowIso,
      });
      this.logger.info('event.left_pre_draw', { eventId, deleteWishlist });
      return {
        ok: true,
        left: true,
        repaired: false,
        infeasible: false,
        changedCount: 0,
      };
    }

    const [allMembers, currentAssignmentList, rules] = await Promise.all([
      this.members.listByEvent(eventId),
      this.assignments.listByEvent(eventId),
      this.exclusions.listByEvent(eventId),
    ]);

    const activeMembers = allMembers.filter((m) => m.status === 'ACTIVE');
    const displayNameBySub = new Map<string, string>();
    for (const m of activeMembers) {
      displayNameBySub.set(m.userSub, m.displayName);
    }

    const currentMap = new Map<string, string>();
    for (const a of currentAssignmentList) {
      currentMap.set(a.giverSub, a.receiverSub);
    }

    const exclusionConstraint = new ExclusionConstraint(
      rules.map((r) => ({ memberA: r.memberA, memberB: r.memberB, symmetric: true })),
    );

    const repairResult = repairAfterDropout(
      activeMembers.map((m) => m.userSub),
      currentMap,
      callerSub,
      [exclusionConstraint],
      this.rng,
      {
        privacyLevel: event.defaultPrivacyLevel,
        avoidMutualPairs: event.avoidMutualPairs,
        formatMemberName: (sub) => displayNameBySub.get(sub) ?? sub,
      },
    );

    if (!repairResult.ok) {
      const organizerNotice: NotificationRecord[] =
        event.organizerSub !== callerSub
          ? [
              {
                recipientSub: event.organizerSub,
                notificationId: this.ids.newId(),
                eventId,
                message: NEUTRAL_INFEASIBLE_ORGANIZER_NOTICE,
                read: false,
                createdAt: nowIso,
              },
            ]
          : [];

      await this.events.commitRepair({
        eventId,
        dropoutSub: callerSub,
        nextMemberSubs,
        nextAssignments: [],
        deleteDropoutWishlist: deleteWishlist,
        notifications: organizerNotice,
        updatedAt: nowIso,
      });

      this.logger.warn('event.left_repair_infeasible', {
        eventId,
        code: repairResult.error.code,
      });

      return {
        ok: true,
        left: true,
        repaired: false,
        infeasible: true,
        changedCount: 0,
        explanation: repairResult.error.message,
      };
    }

    const changedSet = new Set(repairResult.value.changedGivers);
    const nextAssignments: AssignmentRecord[] = [];
    for (const [giverSub, receiverSub] of repairResult.value.assignments.entries()) {
      if (changedSet.has(giverSub)) {
        nextAssignments.push({
          eventId,
          giverSub,
          receiverSub,
          updatedAt: nowIso,
        });
      }
    }

    const notifications: NotificationRecord[] = repairResult.value.changedGivers.map(
      (recipientSub) => ({
        recipientSub,
        notificationId: this.ids.newId(),
        eventId,
        message: NEUTRAL_REPAIR_NOTICE,
        read: false,
        createdAt: nowIso,
      }),
    );

    const fullRepairedAssignments: AssignmentRecord[] = Array.from(
      repairResult.value.assignments.entries(),
    ).map(([giverSub, receiverSub]) => ({
      eventId,
      giverSub,
      receiverSub,
      updatedAt: nowIso,
    }));

    const commitment = this.commitments
      ? buildDrawCommitment(
          eventId,
          fullRepairedAssignments,
          displayNameBySub,
          this.ids.newSalt(),
          nowIso,
        )
      : undefined;

    await this.events.commitRepair({
      eventId,
      dropoutSub: callerSub,
      nextMemberSubs,
      nextAssignments,
      deleteDropoutWishlist: deleteWishlist,
      notifications,
      commitmentHash: commitment?.commitmentHash,
      updatedAt: nowIso,
    });

    if (commitment && this.commitments) {
      await this.commitments.putCommitment(commitment);
    }

    this.logger.info('event.left_repaired', {
      eventId,
      privacyLevel: repairResult.value.privacyLevel,
      changedCount: repairResult.value.changedGivers.length,
    });

    return {
      ok: true,
      left: true,
      repaired: true,
      infeasible: false,
      privacyLevel: repairResult.value.privacyLevel,
      changedCount: repairResult.value.changedGivers.length,
    };
  }
}

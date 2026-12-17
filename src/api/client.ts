/**
 * Typed Amplify Data client wrapper for frontend pages and components.
 * Isolates GraphQL calls behind clean domain-oriented helpers.
 */
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../amplify/data/resource';

export type EventItem = Schema['Event']['type'];
export type NotificationItem = Schema['Notification']['type'];

export interface WishlistItemDraft {
  title: string;
  url?: string;
  approxPrice?: number;
  note?: string;
}

export interface MemberSummaryView {
  userSub: string;
  displayName: string;
  status: string;
}

export interface ExclusionRuleView {
  eventId: string;
  ruleKey: string;
  memberA: string;
  memberB: string;
}

export interface DrawOutcomeView {
  ok: boolean;
  infeasible?: boolean | null;
  drawnCount?: number | null;
  mutualPairsAvoided?: boolean | null;
  explanation?: string | null;
  offendingGivers?: (string | null)[] | null;
  allowedReceivers?: (string | null)[] | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface AssignmentView {
  ok: boolean;
  drawn?: boolean | null;
  receiverSub?: string | null;
  receiverDisplayName?: string | null;
  giftSent?: boolean | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

export interface GifteeWishlistView {
  ok: boolean;
  receiverDisplayName?: string | null;
  items?: WishlistItemDraft[];
  shippingNote?: string | null;
  updatedAt?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

let cachedClient: ReturnType<typeof generateClient<Schema>> | undefined;

function getClient() {
  if (!cachedClient) {
    cachedClient = generateClient<Schema>();
  }
  return cachedClient;
}

export async function listMyEvents(): Promise<EventItem[]> {
  const res = await getClient().models.Event.list();
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load events.');
  }
  return res.data;
}

export async function getEventById(eventId: string): Promise<EventItem | null> {
  const res = await getClient().models.Event.get({ id: eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load event.');
  }
  return res.data;
}

export async function createEventCall(input: {
  name: string;
  budgetAmount: number;
  currency: string;
  exchangeDate: string;
  defaultPrivacyLevel: 'MINIMAL' | 'BALANCED' | 'FULL_REDRAW';
  avoidMutualPairs: boolean;
  displayName: string;
}) {
  const res = await getClient().mutations.createEvent(input);
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to create event.');
  }
  return res.data;
}

export async function joinEventCall(inviteCode: string, displayName: string) {
  const res = await getClient().mutations.joinEvent({ inviteCode, displayName });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to join event.');
  }
  return res.data;
}

export async function getEventMembersCall(eventId: string): Promise<MemberSummaryView[]> {
  const res = await getClient().queries.getEventMembers({ eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load members.');
  }
  if (!res.data?.ok) {
    throw new Error(res.data?.errorMessage ?? 'Could not load members.');
  }
  return (res.data.members ?? []).filter((m): m is MemberSummaryView => m !== null);
}

export async function getMyWishlist(
  eventId: string,
  ownerSub: string,
): Promise<{ items: WishlistItemDraft[]; shippingNote: string }> {
  const res = await getClient().models.Wishlist.get({ eventId, ownerSub });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load wishlist.');
  }
  if (!res.data) {
    return { items: [], shippingNote: '' };
  }
  let parsed: WishlistItemDraft[] = [];
  try {
    const raw = JSON.parse(res.data.items) as unknown;
    if (Array.isArray(raw)) {
      parsed = raw as WishlistItemDraft[];
    }
  } catch {
    parsed = [];
  }
  return {
    items: parsed,
    shippingNote: res.data.shippingNote ?? '',
  };
}

export async function saveMyWishlist(
  eventId: string,
  ownerSub: string,
  items: WishlistItemDraft[],
  shippingNote: string,
): Promise<void> {
  const existing = await getClient().models.Wishlist.get({ eventId, ownerSub });
  const payload = {
    eventId,
    ownerSub,
    items: JSON.stringify(items),
    shippingNote: shippingNote.trim() || undefined,
  };
  const res = existing.data
    ? await getClient().models.Wishlist.update(payload)
    : await getClient().models.Wishlist.create(payload);

  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to save wishlist.');
  }
}

export async function listExclusionsCall(eventId: string): Promise<ExclusionRuleView[]> {
  const res = await getClient().queries.listExclusions({ eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load exclusions.');
  }
  if (!res.data?.ok) {
    throw new Error(res.data?.errorMessage ?? 'Could not load exclusions.');
  }
  return (res.data.rules ?? []).filter((r): r is ExclusionRuleView => r !== null);
}

export async function addExclusionCall(eventId: string, memberA: string, memberB: string) {
  const res = await getClient().mutations.addExclusion({ eventId, memberA, memberB });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to add exclusion.');
  }
  return res.data;
}

export async function removeExclusionCall(eventId: string, ruleKey: string) {
  const res = await getClient().mutations.removeExclusion({ eventId, ruleKey });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to remove exclusion.');
  }
  return res.data;
}

export async function drawEventCall(eventId: string): Promise<DrawOutcomeView | null | undefined> {
  const res = await getClient().mutations.drawEvent({ eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to run draw.');
  }
  return res.data;
}

export async function getMyAssignmentCall(
  eventId: string,
): Promise<AssignmentView | null | undefined> {
  const res = await getClient().queries.getMyAssignment({ eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to fetch assignment.');
  }
  return res.data;
}

export async function getGifteeWishlistCall(
  eventId: string,
): Promise<GifteeWishlistView | null | undefined> {
  const res = await getClient().queries.getGifteeWishlist({ eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to fetch giftee wishlist.');
  }
  if (!res.data) return res.data;
  const normalizedItems: WishlistItemDraft[] = [];
  for (const item of res.data.items ?? []) {
    if (!item) continue;
    normalizedItems.push({
      title: item.title,
      url: item.url ?? undefined,
      approxPrice: item.approxPrice ?? undefined,
      note: item.note ?? undefined,
    });
  }
  return {
    ok: res.data.ok,
    receiverDisplayName: res.data.receiverDisplayName,
    items: normalizedItems,
    shippingNote: res.data.shippingNote,
    updatedAt: res.data.updatedAt,
    errorCode: res.data.errorCode,
    errorMessage: res.data.errorMessage,
  };
}

export async function markGiftSentCall(eventId: string, giftSent: boolean) {
  const res = await getClient().mutations.markGiftSent({ eventId, giftSent });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to update gift status.');
  }
  return res.data;
}

export async function leaveEventCall(eventId: string, deleteWishlist: boolean) {
  const res = await getClient().mutations.leaveEvent({ eventId, deleteWishlist });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to leave event.');
  }
  return res.data;
}

export async function listMyNotifications(): Promise<NotificationItem[]> {
  const res = await getClient().models.Notification.list();
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load notifications.');
  }
  return res.data.filter((n) => !n.read);
}

export interface SantaMessageView {
  messageId: string;
  senderRole: string;
  body: string;
  createdAt: string;
}

export interface SantaThreadView {
  ok: boolean;
  counterpartLabel?: string | null;
  messages: SantaMessageView[];
  errorMessage?: string | null;
}

export interface CommitmentRevealView {
  ok: boolean;
  commitmentHash?: string | null;
  salt?: string | null;
  canonicalJson?: string | null;
  errorMessage?: string | null;
}

export async function markNotificationRead(
  recipientSub: string,
  notificationId: string,
): Promise<void> {
  const res = await getClient().models.Notification.update({
    recipientSub,
    notificationId,
    read: true,
  });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to dismiss notification.');
  }
}

export async function getSantaThreadCall(
  eventId: string,
  role: 'SANTA' | 'GIFTEE',
): Promise<SantaThreadView> {
  const res = await getClient().queries.getSantaThread({ eventId, role });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to load messages.');
  }
  const items: SantaMessageView[] = [];
  for (const m of res.data?.messages ?? []) {
    if (m) items.push(m);
  }
  return {
    ok: res.data?.ok ?? false,
    counterpartLabel: res.data?.counterpartLabel,
    messages: items,
    errorMessage: res.data?.errorMessage,
  };
}

export async function sendSantaMessageCall(
  eventId: string,
  role: 'SANTA' | 'GIFTEE',
  body: string,
) {
  const res = await getClient().mutations.sendSantaMessage({ eventId, role, body });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to send message.');
  }
  return res.data;
}

export async function revealCommitmentCall(
  eventId: string,
): Promise<CommitmentRevealView | null | undefined> {
  const res = await getClient().mutations.revealCommitment({ eventId });
  if (res.errors && res.errors.length > 0) {
    throw new Error(res.errors[0]?.message ?? 'Failed to reveal fairness proof.');
  }
  return res.data;
}

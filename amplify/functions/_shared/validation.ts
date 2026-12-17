/**
 * Shared Zod validation schemas and safe http/https URL sanitizer.
 * Enforces input length limits and prevents javascript:/data: URL injection in wishlists.
 */
import { z } from 'zod';

export const MAX_EVENT_PARTICIPANTS = 50;
export const DEFAULT_INVITE_TTL_HOURS = 168;

export const privacyLevelSchema = z.enum(['MINIMAL', 'BALANCED', 'FULL_REDRAW']);

export const safeHttpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (raw) => {
      if (raw === '') return true;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'URL must use http:// or https://' },
  );

export const wishlistItemSchema = z.object({
  title: z.string().trim().min(1, 'Item title is required').max(120),
  url: safeHttpUrlSchema.optional(),
  approxPrice: z.number().finite().min(0).max(100_000).optional(),
  note: z.string().trim().max(300).optional(),
});

export const createEventInputSchema = z.object({
  name: z.string().trim().min(2, 'Event name must be at least 2 characters').max(80),
  budgetAmount: z.number().finite().positive('Budget must be positive').max(100_000),
  currency: z.string().trim().min(3).max(6).toUpperCase(),
  exchangeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
  defaultPrivacyLevel: privacyLevelSchema.default('BALANCED'),
  avoidMutualPairs: z.boolean().default(true),
  displayName: z.string().trim().min(1, 'Display name is required').max(50),
});

export const joinEventInputSchema = z.object({
  inviteCode: z.string().trim().min(6).max(64),
  displayName: z.string().trim().min(1, 'Display name is required').max(50),
});

export const eventIdInputSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
});

export const addExclusionInputSchema = z
  .object({
    eventId: z.string().trim().min(1).max(128),
    memberA: z.string().trim().min(1).max(128),
    memberB: z.string().trim().min(1).max(128),
  })
  .refine((v) => v.memberA !== v.memberB, {
    message: 'Cannot exclude a member from themselves.',
  });

export const removeExclusionInputSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  ruleKey: z.string().trim().min(1).max(260),
});

export const leaveEventInputSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  deleteWishlist: z.boolean().default(true),
});

export const santaRoleSchema = z.enum(['SANTA', 'GIFTEE']);

export const sendSantaMessageInputSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  role: santaRoleSchema,
  body: z.string().trim().min(1, 'Message cannot be empty').max(500),
});

export const getSantaThreadInputSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  role: santaRoleSchema,
});

export function sanitizeWishlistUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

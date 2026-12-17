# Privacy & Threat Model — Secret Santa, Sorted

## 1. Core Privacy Guarantees

| Data Asset                                | Who Can Read It                               | Who Cannot Read It                                              | Enforcement Mechanism                                                                                                                                                                      |
| :---------------------------------------- | :-------------------------------------------- | :-------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Who I Drew (`Assignment.receiverSub`)** | Only the giver (`giverSub === callerSub`)     | Everyone else, **including the Organizer**                      | `Assignment` has `.disableOperations(['queries', 'mutations', 'subscriptions'])` and zero client auth rules; `getMyAssignment` Lambda has IAM `dynamodb:GetItem` only (no `Query`/`Scan`). |
| **Who Drew Me**                           | **Nobody**                                    | Participants, **Organizer**, all APIs                           | No inverse GSI on `receiverSub` is exposed to any API response.                                                                                                                            |
| **Wishlist & Shipping Note**              | Owner + their assigned Santa (post-draw)      | Other members, Organizer (unless they are the Santa)            | `Wishlist` uses `allow.ownerDefinedIn('ownerSub').identityClaim('sub')`; Santa reads only via `getGifteeWishlist` after Lambda verifies `Assignment(eventId, callerSub)`.                  |
| **Exclusion Rules**                       | Organizer + draw/repair Lambdas               | Non-organizer participants                                      | `ExclusionRule` has all client ops disabled; `listExclusions`/`addExclusion`/`removeExclusion` enforce `event.organizerSub === callerSub`.                                                 |
| **Participant Emails**                    | Cognito Auth only                             | All event members and organizer                                 | Emails are never stored in `Member` or returned by any AppSync query/mutation.                                                                                                             |
| **Dropout Repair Changes**                | Only affected givers receive a neutral notice | Everyone else (never told who changed or who dropped drew whom) | `RepairService` emits `"Your assignment was updated."` with zero names/IDs and supports `BALANCED` decoy swaps.                                                                            |

---

## 2. Role Capabilities Matrix

- **Unauthenticated User**: Can only view public `/lab` sandbox (synthetic names) and Cognito sign-in screen. Zero access to AppSync data.
- **Authenticated Non-Member**: Cannot read `Event` (`ownersDefinedIn('memberSubs')` blocks it), `Member` (`getEventMembers` checks membership), `Wishlist`, `ExclusionRule`, or `Assignment`. Can only attempt `joinEvent` with a valid, unexpired, crypto-random invite code (rate-limited).
- **Participant**: Can read `Event` metadata for events they belong to, manage their own `Wishlist`, view member `displayName` + `status`, reveal their own giftee, read their giftee's wishlist, and leave/delete their own data.
- **Organizer (Blind Host)**: Same assignment privacy as any participant. Can create events, view/edit `ExclusionRule` while `OPEN`, and trigger `drawEvent` once. Cannot view assignments, cannot redraw to fish for a preferred match, and cannot view non-giftee wishlists.

---

## 3. Threats Considered & Mitigations

### Threat 1: Organizer Curiosity / Privileged Insider

- **Attack**: Organizer inspects network responses, runs `listAssignments` via GraphQL console, or queries `ExclusionRule`/`Assignment` directly.
- **Mitigation**: `Assignment` disables all generated GraphQL `queries`, `mutations`, and `subscriptions` and has no client auth rules. `drawEvent` returns only `{ ok, infeasible, drawnCount, mutualPairsAvoided }`.

### Threat 2: Draw Shopping (Re-rolling Until Desired Match)

- **Attack**: Organizer repeatedly triggers `drawEvent` until they draw a specific person.
- **Mitigation**: `drawEvent` executes a single DynamoDB `TransactWriteCommand` that conditionally updates `Event.status` with `ConditionExpression: '#status = :open'` (`OPEN -> DRAWN`) alongside all `Assignment` puts. Concurrent or repeated draw attempts fail atomically with `CONFLICT`.

### Threat 3: Dropout Inference Attack

- **Attack**: Suppose Alice leaves after the draw (`P -> Alice -> S`). Under pure `MINIMAL` repair, if only Bob and Carol get notified that their assignments changed, Bob can deduce he drew Alice (`P`) and now drew Carol (`S`), or infer who Alice had drawn.
- **Mitigation**:
  1. **Neutral notifications**: `RepairService` sends `"Your assignment was updated."` with no mention of the dropout or who else changed.
  2. **`BALANCED` default privacy mode**: Applies the minimal augmenting-path repair plus random valid **decoy swaps** among uninvolved members, breaking the 1-to-1 link between "my assignment changed" and "I was in the dropout's chain."
  3. **`FULL_REDRAW` mode**: Available for groups wanting zero correlation with the prior draw.
  4. `leaveEvent` returns only `changedCount`—never `changedGivers` IDs.

### Threat 4: CloudWatch Log Leakage

- **Attack**: Accidental `console.log(event)` or `console.log(assignments)` persists sensitive mappings or shipping addresses in AWS CloudWatch Logs.
- **Mitigation**: All Lambdas use `StructuredLogger` (`amplify/functions/_shared/logger.ts`), which recursively redacts `email`, `receiverSub`, `assignments`, `shippingNote`, `items`, `wishlist`, `inviteCode`, and `changedGivers`. Enforced by automated tests in `tests/privacy/privacy.test.ts`.

### Threat 5: Predictable RNG / Seed Recovery

- **Attack**: Using `Math.random()` allows predicting draw order or invite codes.
- **Mitigation**: `CryptoRandomSource` uses `crypto.getRandomValues` with rejection sampling; `CryptoIdGenerator` uses Node `crypto.randomInt` / `randomBytes` / `randomUUID`. CI privacy tests scan `lib/` and `amplify/` to forbid `Math.random`.

### Threat 6: Malicious Links & Invite Brute-Force

- **Attack**: Storing `javascript:alert(1)` in a wishlist item URL; brute-forcing invite codes.
- **Mitigation**:
  - `safeHttpUrlSchema` and `sanitizeWishlistUrl` restrict links strictly to `http:` / `https:`, and UI links render with `rel="noopener noreferrer"`.
  - Invite codes are 10-character crypto-random base32 strings (`~50` bits entropy) with 7-day expiry (`inviteExpiresAt`), backed by a DynamoDB conditional `RateLimiter` (`10` attempts / `60s` per user).

### Threat 7: User Data Retention After Leaving

- **Attack**: A participant drops out and wants their address/wishlist removed.
- **Mitigation**: `leaveEvent` atomically marks `Member.status = DROPPED`, removes `callerSub` from `Event.memberSubs`, deletes their `Assignment`, and deletes their `Wishlist` (shipping note + items) in the same DynamoDB transaction.

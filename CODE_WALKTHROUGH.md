# Code Walkthrough

Read the files in this order to understand and defend every line of **Secret Santa, Sorted** to the judges.

## 1. Pure Matching & Repair Engine (`lib/draw-engine/`)

1. [lib/draw-engine/types.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/types.ts)  
   Defines the core contracts (`Constraint`, `RandomSource`, `PrivacyLevel`, `Result<T, E>`, `HallViolation`, `DrawError`) with zero AWS or browser imports.
2. [lib/draw-engine/constraints.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/constraints.ts)  
   Implements `ExclusionConstraint` (symmetric by default), `NotLastYearConstraint` (Open-Closed proof), and `isEdgeAllowed` (which always forbids self-gifting).
3. [lib/draw-engine/rng.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/rng.ts)  
   Provides `CryptoRandomSource` using rejection sampling over `crypto.getRandomValues` and `SeededRandomSource` (Mulberry32) for deterministic tests. Never calls `Math.random()`.
4. [lib/draw-engine/matching.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/matching.ts)  
   Implements Hopcroft–Karp maximum bipartite matching and alternating-path BFS from an unmatched giver to extract a tight Hall violator $S$ where $|N(S)| = |S| - 1$.
5. [lib/draw-engine/randomize.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/randomize.ts)  
   Applies random valid 2-swaps and 3-cycle rotations for near-uniform sampling, with optional mutual-pair ($A \leftrightarrow B$) avoidance and graceful fallback flagging.
6. [lib/draw-engine/repair.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/repair.ts)  
   Runs unweighted BFS from $P$ (who drew dropout $X$) to $S$ (whom $X$ drew), handling $P = S$ naturally and supporting `MINIMAL`, `BALANCED` (decoy swaps among uninvolved members), and `FULL_REDRAW`.
7. [lib/draw-engine/index.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/lib/draw-engine/index.ts)  
   Exports the public engine API (`drawAssignments`, `repairAfterDropout`, constraints, and RNGs).

## 2. Amplify Gen 2 Infrastructure & Authorization

8. [amplify/auth/resource.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/auth/resource.ts)  
   Configures Cognito User Pool email authentication.
9. [amplify/data/resource.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/data/resource.ts)  
   Defines the DynamoDB models (`Event`, `Member`, `Wishlist`, `ExclusionRule`, `Assignment`, `Notification`, `RateLimit`, `Message`, `DrawCommitment`) and custom Lambda queries/mutations. Uses `.identityClaim('sub')` and disables all client operations on `Assignment`, `Member`, `ExclusionRule`, `Message`, `DrawCommitment`, and `RateLimit`.
10. [amplify/backend.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/backend.ts)  
    Wires all 13 Lambda functions, injects table names, enables DynamoDB TTL (`ttlEpoch`) on `RateLimit`, and grants exact least-privilege IAM actions per Lambda (e.g., `getMyAssignment` only gets `dynamodb:GetItem`).

## 3. Ports, Adapters & Services (`amplify/functions/_shared/`)

11. [amplify/functions/_shared/ports/index.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/ports/index.ts)  
    Small ISP interfaces decoupling domain services from DynamoDB, clocks, IDs, and notifications.
12. [amplify/functions/_shared/errors.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/errors.ts) & [amplify/functions/_shared/logger.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/logger.ts)  
    Typed `DomainError` mapping and a redacting `StructuredLogger` so CloudWatch never receives emails, receiver IDs, shipping addresses, or assignment maps.
13. [amplify/functions/_shared/validation.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/validation.ts)  
    Zod input schemas and `sanitizeWishlistUrl` allowing only `http://` and `https://` links.
14. [amplify/functions/_shared/adapters/dynamoStore.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/adapters/dynamoStore.ts) & [inMemoryAdapters.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/adapters/inMemoryAdapters.ts)  
    Production DynamoDB `TransactWriteCommand` store (`OPEN -> DRAWN` conditional draw + atomic dropout repair) and in-memory test fakes.
15. Services (`amplify/functions/_shared/services/`):
    - [eventService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/eventService.ts) & [joinService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/joinService.ts): Event creation, invite expiry, 50-participant cap, rate limiting, and member-scoped rosters.
    - [exclusionService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/exclusionService.ts): Organizer-only exclusion rules.
    - [drawService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/drawService.ts): Single-use draw orchestration returning only `{ ok }` or Hall explanation.
    - [revealService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/revealService.ts): Caller-only `getMyAssignment`, `getGifteeWishlist`, and `markGiftSent`.
    - [repairService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/repairService.ts): Dropout repair (`MINIMAL`/`BALANCED`/`FULL_REDRAW`) emitting neutral `"Your assignment was updated."` notices.
    - [messageService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/messageService.ts) & [commitmentService.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify/functions/_shared/services/commitmentService.ts): Anonymous Q&A and SHA-256 commit-and-reveal proof.

## 4. Frontend & Tests

16. [src/api/client.ts](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/api/client.ts) — Typed Amplify Data GraphQL wrapper.
17. [src/pages/HomePage.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/pages/HomePage.tsx), [src/pages/EventPage.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/pages/EventPage.tsx), [src/pages/DrawLabPage.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/pages/DrawLabPage.tsx) — Mobile-first dashboard, event workspace, and public `/lab` simulator.
18. [src/components/PrivateRevealCard.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/components/PrivateRevealCard.tsx), [WishlistEditor.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/components/WishlistEditor.tsx), [ExclusionEditor.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/components/ExclusionEditor.tsx), [SantaMessagesCard.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/components/SantaMessagesCard.tsx), [FairnessProofCard.tsx](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/src/components/FairnessProofCard.tsx) — UI cards.
19. `tests/` — Property tests (`fast-check` + brute-force oracle), unit tests, port contract tests, and privacy audit tests (`tests/privacy/privacy.test.ts`).

---

## How a Request Flows Through the Layers (`drawEvent` Example)

1. **Client (`EventPage.tsx` → `client.ts`)**: Organizer taps **Draw Names**. Amplify sends an authenticated Cognito JWT GraphQL `drawEvent(eventId)` mutation to AppSync.
2. **Handler (`amplify/functions/draw-event/handler.ts`)**: Extracts `callerSub` from `event.identity`, initializes `DynamoDataStore` + `CryptoRandomSource`, and invokes `DrawService.drawEvent`.
3. **Service (`drawService.ts`)**: Checks `RateLimiter` (`5/min`), validates `eventId` with Zod, verifies `event.organizerSub === callerSub` and `event.status === 'OPEN'`, loads active members and exclusion rules.
4. **Pure Engine (`lib/draw-engine/index.ts`)**: Runs Hopcroft–Karp. If infeasible, returns `HallViolation`; otherwise mixes with crypto-seeded 2-swaps/3-cycles and optional mutual-pair avoidance.
5. **Adapter (`dynamoStore.ts`)**: Computes `SHA-256` commitment hash and commits `Event.status = DRAWN` (`ConditionExpression: #status = :open`) plus all `Assignment` items in one atomic `TransactWriteCommand`.
6. **Response**: Returns `{ ok: true, infeasible: false, drawnCount, mutualPairsAvoided, commitmentHash }` — **zero assignments** leave the backend.

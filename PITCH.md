# Pitch & Judge Q&A — Secret Santa, Sorted

## 60-Second Pitch

Every December, friend groups across cities try to run a Secret Santa—and run into the same three bugs:

1. You exclude couples or roommates, and suddenly the draw fails with no explanation why.
2. Whoever organizes the spreadsheet sees every assignment and ruins their own surprise.
3. Someone drops out two days before Christmas, forcing a full redraw that wrecks everyone's shopping—or leaking who the dropout had drawn.

**Secret Santa, Sorted** is a mobile-first web app on **AWS Amplify Gen 2, Cognito, AppSync, Lambda, and DynamoDB** that solves all three with graph theory and defense-in-depth privacy:

- We model the draw as **bipartite perfect matching** (Hopcroft–Karp). When exclusions make a draw impossible, an alternating-path BFS pinpoints the exact **Hall-condition bottleneck**: _"these 3 people can only give to these 2 people."_
- The **Assignment table has zero client authorization**—even the organizer plays blindly—and draws commit once atomically in a single DynamoDB `TransactWriteItems` call.
- When someone drops out, **shortest-path BFS** repairs the matching with the fewest possible changes, backed by neutral notifications and optional decoy swaps so nobody can infer who dropped out drew whom.

---

## 3-Minute Demo Script

- **0:00–0:30 (Hook & Setup)**: _"Running Secret Santa for 8 friends across 5 cities sounds simple until you exclude couples, keep the host blind, and handle a late dropout. Here's our live Amplify Gen 2 mobile app with our 8 friends already joined."_
- **0:30–1:05 (Hall Violation Moment)**: _"Let's add one too many exclusions and click Draw Names. Instead of a cryptic error, Hopcroft–Karp + alternating-path BFS proves why: 'Draw impossible: these 3 people can only give to these 2 people'—literally Hall's Marriage Theorem in plain English."_
- **1:05–1:25 (Single-Use Atomic Draw)**: _"Remove one rule, click Draw Names. One DynamoDB transaction flips the event from OPEN to DRAWN and writes all assignments—locked so nobody can re-roll. And it publishes a SHA-256 commitment hash."_
- **1:25–2:00 (Blind Host & Two-Phone Reveal)**: _"Look at the organizer's phone vs Bob's phone. No master table anywhere—not even in the API. Both tap 'Open My Secret Envelope' and see only their own giftee, budget-badged wishlist, and private shipping note."_
- **2:00–2:40 (Dropout Repair + Draw Lab)**: _"Now Carol drops out. Her assignment and wishlist are deleted, remaining assignments repair atomically, and affected friends get only a neutral 'Your assignment was updated.' notice. Here in our public Draw Lab (`/lab`), running the exact same TypeScript engine in the browser, you can see why: shortest-path BFS changes as few as 2 assignments in MINIMAL mode, or adds decoy swaps in BALANCED mode to defeat dropout inference."_
- **2:40–3:00 (Fairness Proof & Close)**: _"On exchange day, the host reveals the salt and every browser verifies SHA-256 locally. Tested with `fast-check` property tests against a brute-force oracle and a dedicated privacy audit suite. That's Secret Santa, Sorted."_

---

## 7-Slide Deck Outline

1. **Title**: _Secret Santa, Sorted_ — Provably Fair, Blind-Host Gift Exchanges on AWS Amplify Gen 2.
2. **The 3 Hard Problems**: Infeasible exclusions, organizer spoilers, and leaky/disruptive late dropouts.
3. **Graph Theory Core**: Bipartite matching (Hopcroft–Karp), Hall violator extraction ($|S| = k, |N(S)| = k - 1$), and shortest-path BFS repair.
4. **Zero-Leak Privacy Model**: `Assignment` disabled on AppSync, `GetItem`-only IAM on `getMyAssignment`, redacting CloudWatch logger, and `BALANCED` decoy swaps.
5. **AWS Amplify Gen 2 Architecture**: Clean `handler -> service -> ports -> DynamoDB TransactWriteItems` diagram + shared `lib/draw-engine/`.
6. **Live Demo Highlights**: Infeasibility explainer, two-phone blind reveal, `/lab` interactive dropout diff, SHA-256 commit-and-reveal.
7. **Verification & Depth**: `fast-check` brute-force oracle tests, privacy test suite, Open-Closed `Constraint` extensibility, and Threat Model.

---

## 15 Likely Judge Questions & Strong Answers

1. **Why model this as bipartite matching instead of random shuffling with retries?**  
   Rejection-sampling shuffles waste exponential retries on constrained graphs and can never distinguish "unlucky seed" from "mathematically impossible." Hopcroft–Karp decides feasibility deterministically in $O(E\sqrt{V})$ and gives an exact Hall witness when impossible.

2. **How do you prove your Hall explanation ("k people can only give to k-1 people") is always mathematically valid?**  
   Starting an alternating-path BFS from one unmatched giver $u_0$ in a maximum matching can never reach an unmatched receiver (otherwise an augmenting path would exist). Every reachable receiver in $T$ maps bijectively via matched edges to $S \setminus \{u_0\}$, guaranteeing $N(S) = T$ and $|S| = |T| + 1$.

3. **Is your randomization provably uniform across all valid matchings?**  
   No—we explicitly document in `ALGORITHMS.md` and `randomize.ts` that 2-swap and 3-cycle Markov chains produce _near-uniform_ samples. Exact uniform sampling over arbitrary bipartite graphs reduces to computing the permanent, which is #P-hard. We use `crypto.getRandomValues` rejection sampling and seed-shuffle initial edges.

4. **How do you handle a dropout when $P = S$ (the dropout was in a mutual pair $P \leftrightarrow X$)?**  
   Removing $X$ leaves $P$ unmatched on both the giver and receiver sides. Because self-loops ($P \to P$) are excluded from the residual adjacency list, unweighted BFS from $P$ to $P$ skips length-1 and naturally finds the shortest valid alternating cycle/path (changing $\ge 2$ assignments).

5. **Couldn't a clever participant deduce who dropped out drew whom from a `MINIMAL` repair notification?**  
   Yes—that's the **dropout inference attack** documented in `PRIVACY.md`. That's why our default mode is `BALANCED`, which applies random valid decoy swaps among uninvolved members so receiving `"Your assignment was updated."` no longer implies you were in the dropout's chain.

6. **How do you guarantee even the organizer cannot peek at DynamoDB or AppSync?**  
   `Assignment` has `.disableOperations(['queries', 'mutations', 'subscriptions'])` and zero client auth rules (`allow.group('INTERNAL_LAMBDA_ONLY')`), so no AppSync endpoint exists to list assignments. Inside Lambda, `getMyAssignment` only gets IAM `dynamodb:GetItem` (never `Query` or `Scan`), and `drawEvent` returns only `{ ok, drawnCount }`.

7. **What prevents an organizer from redrawing repeatedly until they get a friend they like?**  
   `drawEvent` updates `Event.status` with `ConditionExpression: '#status = :open'` inside the same DynamoDB `TransactWriteCommand` that inserts all `Assignment` items. Once `DRAWN`, any second call fails atomically with `CONFLICT`.

8. **Why cap events at 50 participants?**  
   DynamoDB `TransactWriteItems` supports at most 100 items per transaction. Capping at 50 guarantees the initial draw (50 assignments + 1 event update = 51 items) and dropout repair (1 event + 1 member + 1 delete + $\le 49$ puts + 1 wishlist delete = 53 items) always fit atomically inside one transaction.

9. **Why keep notifications in-app by default instead of AWS SES?**  
   New AWS accounts start in SES Sandbox mode where only verified recipient emails succeed. Abstracting behind a `Notifier` port with `InAppNotifier` (DynamoDB) as default lets any judge join and test on their own phone without SES friction, while keeping `SesNotifier` pluggable via OCP.

10. **How does your architecture honor Open-Closed and Dependency Inversion without over-engineering?**  
    New draw rules implement a 1-method `Constraint.allows(g, r)` interface (proven by `NotLastYearConstraint` without touching the engine). Services depend on small ISP ports (`EventStore`, `AssignmentStore`, `RateLimiter`, `Clock`), injected via constructors so unit/privacy tests run in milliseconds with in-memory fakes.

11. **How did you avoid Amplify Gen 2 circular CloudFormation stack dependencies?**  
    Every Lambda bound as a custom AppSync resolver sets `resourceGroupName: 'data'` in `defineFunction`, placing it in the `data` nested stack alongside the DynamoDB tables whose names and IAM ARNs it receives in `amplify/backend.ts`.

12. **What stops a user from injecting `javascript:alert(1)` in a wishlist link or joining someone else's event?**  
    Wishlist URLs are validated with Zod (`safeHttpUrlSchema`) and sanitized server-side (`sanitizeWishlistUrl`) to `http:` / `https:` only, and rendered with `rel="noopener noreferrer"`. Joining requires a 10-char crypto-random expiring `inviteCode` (`byInviteCode` GSI) and is rate-limited in DynamoDB with TTL cleanup.

13. **How do you test that CloudWatch logs never leak assignments or emails?**  
    `StructuredLogger` recursively redacts sensitive keys (`email`, `receiverSub`, `assignments`, `shippingNote`, `items`, `inviteCode`, `changedGivers`). `tests/privacy/privacy.test.ts` runs the full lifecycle against an `InMemoryLogSink` and asserts zero sensitive substrings appear in any log entry.

14. **How does commit-and-reveal verification work without leaking assignments early?**  
    At draw/repair time, the backend hashes `SHA-256(128-bit random salt + ':' + canonical sorted JSON)` and stores the hash on `Event.commitmentHash`, keeping the salt in a Lambda-only `DrawCommitment` table. On exchange day, the organizer publishes the salt and every browser verifies `crypto.subtle.digest('SHA-256', ...)` locally.

15. **What happens if a user wants to delete their personal data after joining?**  
    `leaveEvent` marks `Member.status = DROPPED`, removes their `sub` from `Event.memberSubs`, deletes their `Assignment` and `Wishlist` (including shipping address) in one DynamoDB transaction, and repairs the remaining group even if repair is infeasible (never trapping user data).

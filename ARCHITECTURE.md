# Architecture — Secret Santa, Sorted

## System Overview

**Secret Santa, Sorted** separates pure graph algorithms from AWS infrastructure via a hexagonal (`handler -> service -> ports -> adapters`) architecture. The exact same bipartite matching and dropout repair engine runs in AWS Lambda, in Vitest/`fast-check` property tests, and in the browser at `/lab`.

```mermaid
flowchart LR
    Phone["Mobile Browser<br/>React + Vite + Amplify UI"]
    Lab["/lab Draw Lab<br/>lib/draw-engine in Browser"]
    Cognito["Amazon Cognito<br/>User Pools (Email Auth)"]
    AppSync["AWS AppSync<br/>GraphQL API"]

    subgraph Lambdas["AWS Lambda (Thin Handlers -> Services -> Ports -> Adapters)"]
        CreateJoin["createEvent / joinEvent<br/>getEventMembers"]
        ExclFn["listExclusions / addExclusion<br/>removeExclusion"]
        DrawFn["drawEvent<br/>(CryptoRandomSource)"]
        RevealFn["getMyAssignment / getGifteeWishlist<br/>markGiftSent"]
        LeaveFn["leaveEvent<br/>(Shortest-Path Repair)"]
        ExtraFn["sendSantaMessage / getSantaThread<br/>revealCommitment"]
    end

    subgraph DDB["Amazon DynamoDB"]
        EventTbl["Event (member read)"]
        WishlistTbl["Wishlist (owner CRUD)"]
        NotifTbl["Notification (recipient read)"]
        InternalTbls["Lambda-Only Tables:<br/>Assignment, Member, ExclusionRule,<br/>Message, DrawCommitment, RateLimit (TTL)"]
    end

    Phone -->|Sign In / JWT| Cognito
    Phone -->|GraphQL + JWT| AppSync
    Phone -.->|Zero-AWS sandbox| Lab
    AppSync --> CreateJoin & ExclFn & DrawFn & RevealFn & LeaveFn & ExtraFn
    AppSync -->|Scoped Auth| EventTbl & WishlistTbl & NotifTbl
    CreateJoin & ExclFn & DrawFn & RevealFn & LeaveFn & ExtraFn -->|Least-Privilege IAM + TransactWriteItems| DDB
```

## Layer Boundaries & SOLID Principles

1. **Pure Domain Core (`lib/draw-engine/`)**:
   - Zero AWS, Amplify, or DOM imports.
   - **OCP**: New rules (e.g., `NotLastYearConstraint`) implement `Constraint.allows(giver, receiver)` without editing matching or repair logic.
   - Returns typed `Result<T, E>` unions instead of throwing exceptions for expected failures like `INFEASIBLE`.

2. **Application Services (`amplify/functions/_shared/services/`)**:
   - **SRP**: One focused service per responsibility (`EventService`, `JoinService`, `ExclusionService`, `DrawService`, `RevealService`, `RepairService`, `MessageService`, `CommitmentService`).
   - **DIP**: Services accept small, Interface-Segregated (`ISP`) ports (`EventStore`, `MemberStore`, `ExclusionStore`, `WishlistStore`, `AssignmentStore`, `MessageStore`, `CommitmentStore`, `Notifier`, `RateLimiter`, `Clock`, `IdGenerator`) via constructors.

3. **Adapters (`amplify/functions/_shared/adapters/`)**:
   - **LSP**: Both `DynamoDataStore` (production) and `InMemoryDatabase` (unit/privacy tests) satisfy the exact same port contracts verified by `tests/adapters/storeContract.test.ts`.
   - `StructuredLogger` (`_shared/logger.ts`) redacts sensitive keys (`email`, `receiverSub`, `assignments`, `shippingNote`, `items`, `inviteCode`, `changedGivers`) before writing to CloudWatch.

4. **Thin Lambda Handlers (`amplify/functions/*/handler.ts`)**:
   - Every handler executes: extract Cognito `sub` from `event.identity` → validate input with Zod inside the service → call service → map `DomainError` cleanly without leaking stack traces.
   - Every function declares `resourceGroupName: 'data'` in `defineFunction` to prevent CDK circular stack dependencies, and receives per-function least-privilege DynamoDB IAM grants in `amplify/backend.ts`.

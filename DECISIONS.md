# Architecture & Engineering Decisions

## ADR-001: Pure TypeScript Draw Engine (`lib/draw-engine/`) with Zero Dependencies

- **Decision**: Keep all matching, Hall-condition explanation, randomization, and dropout repair in pure TypeScript under `lib/draw-engine/` with no AWS SDK, Amplify, or DOM imports.
- **Alternatives**: Put matching logic directly inside a Lambda handler; call a Python/OR-Tools microservice.
- **Reason**: The exact same verified algorithm runs in AWS Lambda, in Vitest/`fast-check` property tests, and in the browser Draw Lab (`/lab`) with zero drift and millisecond execution.

## ADR-002: Single-Call `TransactWriteItems` & 50-Member Group Cap

- **Decision**: Cap active participants per event at 50 and persist all `Assignment` items plus the conditional `Event` status transition (`OPEN -> DRAWN`) in one DynamoDB `TransactWriteItems` call.
- **Alternatives**: Sequential `PutItem` calls with rollback logic; DynamoDB Streams async fan-out.
- **Reason**: DynamoDB transactions support up to 100 operations. Keeping groups $\le 50$ guarantees atomic, single-use draws and atomic dropout repairs with zero partial-state leaks.

## ADR-003: In-App Notifications Default Behind `Notifier` Port

- **Decision**: Model notifications behind an ISP `Notifier` port with `InAppNotifier` (DynamoDB) as default and `SesNotifier` as an optional adapter.
- **Alternatives**: Require AWS SES emails for every action.
- **Reason**: New AWS accounts start in SES Sandbox mode (verified recipients only). Using `InAppNotifier` ensures the live demo works reliably on any judge's phone without email verification friction.

## ADR-004: 2-Swaps + 3-Cycles Randomization Over Exact Uniform Sampling

- **Decision**: Start from a shuffled Hopcroft–Karp matching and apply $O(n^2)$ crypto-seeded 2-swaps and 3-cycles, documented as near-uniform.
- **Alternatives**: Enumerate all perfect matchings (exponential); Markov chain with determinant/permanent estimates.
- **Reason**: Exact uniform sampling over constrained bipartite graphs is #P-hard. Local 2-swaps and 3-cycles run in sub-millisecond time while supporting optional mutual-pair avoidance cleanly.

## ADR-005: `Result<T, E>` Typed Errors Instead of Exceptions for Domain Outcomes

- **Decision**: Return discriminated `Result<T, E>` unions for expected failures (`INFEASIBLE`, `TOO_FEW_MEMBERS`, `DUPLICATE_MEMBER`, etc.).
- **Alternatives**: Throw custom `Error` subclasses across engine boundaries.
- **Reason**: Makes infeasibility (with Hall violator payload) a first-class, compiler-checked return value for both the Lambda API and the Draw Lab UI.

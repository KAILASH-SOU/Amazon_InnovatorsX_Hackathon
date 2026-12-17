# Secret Santa, Sorted

A privacy-first Secret Santa web app built on **AWS Amplify Gen 2**, **Amazon Cognito**, **AWS AppSync**, **AWS Lambda**, and **Amazon DynamoDB**, powered by a pure TypeScript bipartite matching and shortest-path dropout repair engine.

## Why This Exists

Running a Secret Santa across friends in different cities breaks in three predictable places:

1. **Impossible exclusions**: Excluding couples/households can silently make a valid draw impossible—most apps just hang or fail with `"Error"`. We find the exact **Hall-condition bottleneck** and explain it in plain English: _"Draw impossible: these 3 people can only give to these 2 people."_
2. **Organizer peeking**: Most tools let the host see every pairing. Here, the `Assignment` table has **zero client-facing authorization**, `getMyAssignment` only has `dynamodb:GetItem` IAM permission, and even the organizer plays blindly.
3. **Late dropouts**: When someone drops out after the draw, naive re-draws ruin everyone's shopping or leak who the dropout drew. We repair the graph via **shortest-path BFS** (`MINIMAL`, `BALANCED` with decoy swaps, or `FULL_REDRAW`) and emit only neutral `"Your assignment was updated."` notices.

---

## Run It in 5 Minutes

### Prerequisites

- Node.js 20+ (tested on Node v23.11.0 / npm 10.9.2)
- An AWS account + configured AWS CLI credentials (for cloud sandbox/deploy only — the public **Draw Lab** and all unit/property/privacy tests run 100% locally without AWS).

### Option A: Instant Local Demo + Tests (No AWS Needed, < 60 Seconds)

```bash
npm install
npm test          # Runs 30 unit, fast-check property, contract, and privacy tests
npm run dev       # Open http://localhost:5173/lab for the interactive Draw Lab
```

### Option B: Full AWS Amplify Gen 2 Cloud Sandbox (5 Minutes)

1. Start your isolated cloud backend sandbox (provisions Cognito, AppSync, 13 Lambdas, and DynamoDB):
   ```bash
   npx ampx sandbox
   ```
   Wait until it prints `amplify_outputs.json` generated.
2. Seed an 8-person cross-city demo event with 3 couple exclusions (optional, in a new terminal):
   ```bash
   DEMO_USER_PASSWORD="TempDemoPassword123!" npm run seed:demo
   ```
   _(Verify offline first with `npm run seed:demo:dry`.)_
3. Start the frontend:
   ```bash
   npm run dev
   ```
4. Run the sandbox smoke check:
   ```bash
   RUN_SANDBOX_E2E=1 npm test
   ```

### Deploy to Amplify Hosting (Production URL)

1. Push `main` to GitHub.
2. In **AWS Console → AWS Amplify → Create new app → GitHub**, select this repository and `main`.
3. Amplify uses [amplify.yml](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/amplify.yml) (`npx ampx pipeline-deploy` + `npm run build`).
4. In **Amplify Console → Hosting → Rewrites and redirects**, add an SPA rule so direct links to `/lab` work:
   - Source address: `/<*>`
   - Target address: `/index.html`
   - Type: `200 (Rewrite)`

---

## Architecture & Documentation

- [ARCHITECTURE.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/ARCHITECTURE.md) — Mermaid diagram, layers, and SOLID design
- [ALGORITHMS.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/ALGORITHMS.md) — Hopcroft–Karp matching, Hall violator search, and BFS repair worked examples
- [PRIVACY.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/PRIVACY.md) — Threat model, role matrix, and dropout inference mitigations
- [CODE_WALKTHROUGH.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/CODE_WALKTHROUGH.md) — File-by-file reading guide for code review
- [DECISIONS.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/DECISIONS.md) — Architecture Decision Records (ADRs)
- [DEMO_RUNBOOK.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/DEMO_RUNBOOK.md) — Live demo checklist and offline fallback
- [PITCH.md](file:///Users/kailashsou/Desktop/Hackathons/Secret%20Santa/PITCH.md) — 60s pitch, 3m demo script, slides, and 15 judge Q&As

## Verification Commands

```bash
npm test             # Vitest unit, property (fast-check), contract, and privacy suites
npm run typecheck    # Strict tsc across app, node, test, and amplify backend
npm run lint         # ESLint strictTypeChecked (--max-warnings 0)
npm run build        # Production Vite bundle
npm run format:check # Prettier verification
```

## Mobile Screenshots

_(Add screenshots from your deployed mobile URL here after running your final rehearsal: e.g. Hall infeasibility banner, two-phone private envelope reveal, and `/lab` dropout repair diff.)_

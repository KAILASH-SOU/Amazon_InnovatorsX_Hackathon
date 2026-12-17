# Demo Runbook — Secret Santa, Sorted

## Pre-Show Checklist (T-15 Minutes)

1. **Verify Live URL**: Open your deployed Amplify Hosting URL on **Laptop** (Organizer) and **Phone 2** (Participant) — plus `#/lab` open in a backup tab.
2. **Pre-Seeded Event**: Ensure you ran `DEMO_USER_PASSWORD="..." npm run seed:demo` (or have an `OPEN` 8-person event _"Cross-City Christmas 2026"_ with 3 couple exclusions ready).
3. **Browser Sessions**:
   - **Laptop / Phone 1**: Signed in as `demo-alice@example.com` (Organizer).
   - **Phone 2**: Signed in as `demo-bob@example.com` (Participant) — or incognito mobile window.
   - **Phone 3 / Backup tab**: Signed in as `demo-carol@example.com` (Dropout volunteer).
4. **Local Terminal Backup**: Have `npm test` output or terminal ready to show `fast-check` + `privacy.test.ts` passing if asked.

---

## Live Demo Flow (3 Minutes)

1. **Event & Exclusions (0:00–0:35)**:
   - On Laptop (Organizer), show _"Cross-City Christmas 2026"_ (`$40 USD`, Dec 25) with 8 cross-city friends, wishlists, and 3 couple exclusions.
2. **Memorable Moment #1 — "Why can't we draw?" (0:35–1:05)**:
   - Add exclusions blocking `{Alice, Bob, Carol}` from each other (leaving only Dave/Eve or bottlenecking a subgroup).
   - Click **Draw Names (Runs Once)** → UI shows the red **Hall's Condition Violated** box explaining: _"Draw impossible: these k people (...) can only give to these k-1 people (...)."_ with visual Bottlenecked Givers vs Eligible Receivers chips.
3. **Fix & Single-Use Draw (1:05–1:25)**:
   - Remove the bottleneck exclusion → Click **Draw Names (Runs Once)**.
   - Show the draw succeeds atomically (`OPEN -> DRAWN`), the button locks (`Draw completed! Re-draws are locked`), and the **SHA-256 Fairness Proof** hash appears.
4. **Memorable Moment #2 — Blind Organizer & Two-Phone Envelope Reveal (1:25–2:00)**:
   - Hold Phone 1 (Organizer) and Phone 2 (Bob) side by side.
   - Point out Organizer has **no master assignment table**—only their own sealed envelope.
   - Tap **Open My Secret Envelope** on both phones → each sees a _different_ giftee, their private wishlist with budget badges, and shipping note. Optionally send an anonymous Santa Q&A message!
5. **Memorable Moment #3 — Dropout Repair & Draw Lab (2:00–2:40)**:
   - On Carol's session, click **Leave Event** → **Confirm Leave Event**.
   - Show the neutral notification (`"Your assignment was updated."`) without leaking who Carol drew.
   - Switch to **Draw Lab** (`/lab`) → load _8 Friends + Couples_ → Run Matching Engine → pick `Bob` under `MINIMAL` → click **Simulate Dropout Repair** → show the highlighted **`CHANGED`** badges (_"Only 2 assignment(s) changed"_), then toggle `BALANCED` to show decoy swaps defeating dropout inference!
6. **Commit-and-Reveal Proof (2:40–3:00)**:
   - Back on Organizer's screen, click **Reveal Final Proof (Exchange Day)** to reveal the salt and verify `SHA-256(salt + assignments)` matches the original commitment in the browser.

---

## Offline / AWS Outage Fallback Plan

If conference Wi-Fi or live AWS services hiccup during judging:

1. Open the local/cached **`/lab`** (or **`#/lab`**) page — runs the exact production `lib/draw-engine/` 100% locally in the browser with zero network calls! Walk through:
   - _Preset: Hall Violation_ → show exact Hall violator $S$ vs $N(S)$.
   - _Preset: 8 Friends + Couples_ → Run Draw → Simulate Dropout (`MINIMAL` vs `BALANCED`).
2. In terminal, run `npm run seed:demo:dry` and `npm test` to show all 30 property, service, contract, and privacy tests passing live in ~4 seconds.

/**
 * Public Draw Lab (/lab): runs the pure lib/draw-engine/ directly in the browser on synthetic names.
 * Demonstrates feasibility, Hall-condition infeasibility explanations, and dropout repair diffs
 * without touching any real events or AWS resources.
 */
import { useState } from 'react';
import {
  CryptoRandomSource,
  ExclusionConstraint,
  drawAssignments,
  repairAfterDropout,
  type DrawError,
  type ExclusionPair,
  type PrivacyLevel,
  type RepairSuccess,
} from '../../lib/draw-engine';

interface DrawLabPageProps {
  readonly onExitLab?: () => void;
}

const PRESET_COUPLES_MEMBERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Eve', 'Frank', 'Grace', 'Heidi'];
const PRESET_COUPLES_EXCLUSIONS: ExclusionPair[] = [
  { memberA: 'Alice', memberB: 'Bob' },
  { memberA: 'Carol', memberB: 'Dave' },
  { memberA: 'Eve', memberB: 'Frank' },
];

const PRESET_HALL_MEMBERS = ['Alice', 'Bob', 'Carol', 'Dave', 'Eve'];
const PRESET_HALL_EXCLUSIONS: ExclusionPair[] = [
  { memberA: 'Alice', memberB: 'Bob' },
  { memberA: 'Alice', memberB: 'Carol' },
  { memberA: 'Bob', memberB: 'Carol' },
];

function samePair(a: ExclusionPair, b: ExclusionPair): boolean {
  return (
    (a.memberA === b.memberA && a.memberB === b.memberB) ||
    (a.memberA === b.memberB && a.memberB === b.memberA)
  );
}

export function DrawLabPage({ onExitLab }: DrawLabPageProps) {
  const [members, setMembers] = useState<string[]>(PRESET_COUPLES_MEMBERS);
  const [exclusions, setExclusions] = useState<ExclusionPair[]>(PRESET_COUPLES_EXCLUSIONS);
  const [newName, setNewName] = useState('');
  const [pairA, setPairA] = useState('Alice');
  const [pairB, setPairB] = useState('Grace');
  const [avoidMutualPairs, setAvoidMutualPairs] = useState(true);

  const [drawMap, setDrawMap] = useState<ReadonlyMap<string, string> | null>(null);
  const [drawError, setDrawError] = useState<DrawError | null>(null);
  const [mutualFlag, setMutualFlag] = useState<string | null>(null);

  const [dropoutTarget, setDropoutTarget] = useState<string>('Bob');
  const [privacyLevel, setPrivacyLevel] = useState<PrivacyLevel>('MINIMAL');
  const [repairOutcome, setRepairOutcome] = useState<RepairSuccess | null>(null);
  const [repairError, setRepairError] = useState<DrawError | null>(null);

  const rng = new CryptoRandomSource();

  function loadPreset(nextMembers: string[], nextExclusions: ExclusionPair[]) {
    setMembers(nextMembers);
    setExclusions(nextExclusions);
    setPairA(nextMembers[0] ?? '');
    setPairB(nextMembers[1] ?? '');
    setDropoutTarget(nextMembers[1] ?? nextMembers[0] ?? '');
    setDrawMap(null);
    setDrawError(null);
    setMutualFlag(null);
    setRepairOutcome(null);
    setRepairError(null);
  }

  function handleAddMember() {
    const clean = newName.trim();
    if (!clean || members.includes(clean) || members.length >= 16) return;
    setMembers([...members, clean]);
    setNewName('');
    setDrawMap(null);
    setRepairOutcome(null);
  }

  function handleRemoveMember(name: string) {
    const next = members.filter((m) => m !== name);
    setMembers(next);
    setExclusions(exclusions.filter((ex) => ex.memberA !== name && ex.memberB !== name));
    setDrawMap(null);
    setRepairOutcome(null);
  }

  function handleAddExclusion() {
    if (!pairA || !pairB || pairA === pairB) return;
    const candidate: ExclusionPair = { memberA: pairA, memberB: pairB };
    if (exclusions.some((ex) => samePair(ex, candidate))) return;
    setExclusions([...exclusions, candidate]);
    setDrawMap(null);
    setDrawError(null);
    setRepairOutcome(null);
  }

  function handleRemoveExclusion(idx: number) {
    setExclusions(exclusions.filter((_, i) => i !== idx));
    setDrawMap(null);
    setDrawError(null);
    setRepairOutcome(null);
  }

  function handleRunDraw() {
    setRepairOutcome(null);
    setRepairError(null);
    const res = drawAssignments(members, [new ExclusionConstraint(exclusions)], rng, {
      avoidMutualPairs,
    });
    if (!res.ok) {
      setDrawMap(null);
      setDrawError(res.error);
      setMutualFlag(null);
      return;
    }
    setDrawError(null);
    setDrawMap(res.value.assignments);
    if (!members.includes(dropoutTarget)) {
      setDropoutTarget(members[0] ?? '');
    }
    setMutualFlag(
      res.value.mutualPairsAvoided
        ? '0 mutual pairs (A ↔ B)'
        : `${String(res.value.mutualPairCount)} mutual pair(s) mathematically unavoidable`,
    );
  }

  function handleSimulateDropout() {
    if (!drawMap || !dropoutTarget) return;
    const res = repairAfterDropout(
      members,
      drawMap,
      dropoutTarget,
      [new ExclusionConstraint(exclusions)],
      rng,
      {
        privacyLevel,
        avoidMutualPairs,
      },
    );
    if (!res.ok) {
      setRepairOutcome(null);
      setRepairError(res.error);
      return;
    }
    setRepairError(null);
    setRepairOutcome(res.value);
  }

  const changedSet = new Set(repairOutcome?.changedGivers ?? []);

  return (
    <div className="page-stack">
      <section className="card">
        <div className="section-header">
          <h1>Draw Lab</h1>
          <span className="badge badge-warn">Sandbox Data</span>
        </div>
        <p className="muted small">
          Runs the exact production <code>lib/draw-engine</code> matching &amp; shortest-path repair
          algorithm locally in your browser on synthetic names. It never reads or writes real
          events.
        </p>

        <div className="row-actions" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => {
              loadPreset(PRESET_COUPLES_MEMBERS, PRESET_COUPLES_EXCLUSIONS);
            }}
          >
            Preset: 8 Friends + Couples
          </button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              loadPreset(PRESET_HALL_MEMBERS, PRESET_HALL_EXCLUSIONS);
            }}
          >
            Preset: Hall Violation
          </button>
          {onExitLab && (
            <button type="button" className="ghost-btn" onClick={onExitLab}>
              Back to App
            </button>
          )}
        </div>
      </section>

      <section className="card">
        <h2>1. Sandbox Participants ({members.length})</h2>
        <div className="chip-wrap">
          {members.map((m) => (
            <span key={m} className="chip">
              {m}
              {members.length > 2 && (
                <button
                  type="button"
                  aria-label={`Remove ${m}`}
                  className="chip-x"
                  onClick={() => {
                    handleRemoveMember(m);
                  }}
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
        <div className="two-col" style={{ marginTop: 10 }}>
          <input
            type="text"
            aria-label="New sandbox participant name"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
            }}
            placeholder="Add fake name..."
            maxLength={24}
          />
          <button type="button" className="secondary-btn" onClick={handleAddMember}>
            Add Person
          </button>
        </div>

        <div className="divider" />
        <h2>2. Symmetric Exclusions ({exclusions.length})</h2>
        {exclusions.length > 0 && (
          <ul className="stack-list">
            {exclusions.map((ex, idx) => (
              <li key={`${ex.memberA}-${ex.memberB}`} className="list-row">
                <span>
                  {ex.memberA} ↔ {ex.memberB}
                </span>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    handleRemoveExclusion(idx);
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="two-col" style={{ marginTop: 10 }}>
          <select
            aria-label="Sandbox first member"
            value={pairA}
            onChange={(e) => {
              setPairA(e.target.value);
            }}
          >
            {members.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            aria-label="Sandbox second member"
            value={pairB}
            onChange={(e) => {
              setPairB(e.target.value);
            }}
          >
            {members.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div className="row-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-btn" onClick={handleAddExclusion}>
            Exclude Pair
          </button>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={avoidMutualPairs}
              onChange={(e) => {
                setAvoidMutualPairs(e.target.checked);
              }}
            />
            Avoid mutual pairs
          </label>
        </div>
      </section>

      <section className="card">
        <h2>3. Feasibility &amp; Draw</h2>
        <button type="button" className="primary-btn" onClick={handleRunDraw}>
          Run Matching Engine
        </button>

        {drawError && (
          <div className="infeasible-box">
            <strong>Why can&apos;t we draw?</strong>
            <p>{drawError.message}</p>
            {drawError.code === 'INFEASIBLE' && (
              <div className="two-col" style={{ marginTop: 8 }}>
                <div>
                  <div className="small">
                    <strong>
                      Offending Givers (S, k={drawError.violation.offendingGivers.length})
                    </strong>
                  </div>
                  <div className="chip-wrap">
                    {drawError.violation.offendingGivers.map((g) => (
                      <span key={g} className="badge badge-warn">
                        {g}
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="small">
                    <strong>
                      Eligible Receivers (N(S), k-1={drawError.violation.allowedReceivers.length})
                    </strong>
                  </div>
                  <div className="chip-wrap">
                    {drawError.violation.allowedReceivers.length === 0 ? (
                      <span className="muted small">None</span>
                    ) : (
                      drawError.violation.allowedReceivers.map((r) => (
                        <span key={r} className="badge badge-ok">
                          {r}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {drawMap && (
          <div style={{ marginTop: 12 }}>
            <p className="feedback-ok">Valid draw found! ({mutualFlag})</p>
            <ul className="stack-list">
              {Array.from(drawMap.entries()).map(([giver, receiver]) => (
                <li key={giver} className="list-row">
                  <span>
                    <strong>{giver}</strong> → {receiver}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {drawMap && (
        <section className="card">
          <h2>4. Simulate Late Dropout &amp; Shortest-Path Repair</h2>
          <div className="two-col">
            <label>
              Who drops out?
              <select
                value={dropoutTarget}
                onChange={(e) => {
                  setDropoutTarget(e.target.value);
                }}
              >
                {members.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Privacy Level
              <select
                value={privacyLevel}
                onChange={(e) => {
                  setPrivacyLevel(e.target.value as PrivacyLevel);
                }}
              >
                <option value="MINIMAL">MINIMAL (Fewest Changes)</option>
                <option value="BALANCED">BALANCED (Minimal + Decoy Swaps)</option>
                <option value="FULL_REDRAW">FULL_REDRAW</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            className="primary-btn"
            style={{ marginTop: 10 }}
            onClick={handleSimulateDropout}
          >
            Simulate Dropout Repair
          </button>

          {repairError && (
            <div className="infeasible-box">
              <strong>Repair Impossible</strong>
              <p>{repairError.message}</p>
            </div>
          )}

          {repairOutcome && (
            <div style={{ marginTop: 12 }}>
              <p className="feedback-ok">
                Only <strong>{repairOutcome.changedGivers.length}</strong> assignment(s) changed (
                {repairOutcome.privacyLevel} mode • minimal BFS path=
                {repairOutcome.minimalChangedCount}, decoy swaps={repairOutcome.decoySwapsApplied}).
              </p>
              <ul className="stack-list">
                {Array.from(repairOutcome.assignments.entries()).map(([giver, receiver]) => {
                  const changed = changedSet.has(giver);
                  const oldReceiver = drawMap.get(giver);
                  return (
                    <li key={giver} className={changed ? 'list-row changed-row' : 'list-row'}>
                      <span>
                        <strong>{giver}</strong> → {receiver}
                        {changed && oldReceiver && (
                          <span className="muted small"> (was {oldReceiver})</span>
                        )}
                      </span>
                      {changed && <span className="badge badge-warn">CHANGED</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

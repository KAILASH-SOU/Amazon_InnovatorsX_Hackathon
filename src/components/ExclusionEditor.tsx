/**
 * Organizer-only exclusion rule manager.
 * Hidden from regular participants; rules are symmetric (A <-> B off-limits).
 */
import { useState, type FormEvent } from 'react';
import {
  addExclusionCall,
  removeExclusionCall,
  type ExclusionRuleView,
  type MemberSummaryView,
} from '../api/client';

interface ExclusionEditorProps {
  readonly eventId: string;
  readonly isOpen: boolean;
  readonly members: readonly MemberSummaryView[];
  readonly rules: readonly ExclusionRuleView[];
  readonly onChanged: () => Promise<void>;
}

export function ExclusionEditor({
  eventId,
  isOpen,
  members,
  rules,
  onChanged,
}: ExclusionEditorProps) {
  const activeMembers = members.filter((m) => m.status === 'ACTIVE');
  const [memberA, setMemberA] = useState(activeMembers[0]?.userSub ?? '');
  const [memberB, setMemberB] = useState(activeMembers[1]?.userSub ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameBySub = new Map<string, string>();
  for (const m of members) {
    nameBySub.set(m.userSub, m.displayName);
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    const first = memberA || activeMembers[0]?.userSub || '';
    const second = memberB || activeMembers[1]?.userSub || '';
    if (!first || !second || first === second) {
      setError('Pick two different active participants.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await addExclusionCall(eventId, first, second);
      if (!res?.ok) {
        setError(res?.errorMessage ?? 'Could not add exclusion.');
      } else {
        await onChanged();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add exclusion.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(ruleKey: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await removeExclusionCall(eventId, ruleKey);
      if (!res?.ok) {
        setError(res?.errorMessage ?? 'Could not remove exclusion.');
      } else {
        await onChanged();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove exclusion.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <h2>Organizer Exclusions</h2>
        <span className="pill">Organizer-only</span>
      </div>
      <p className="muted">Exclude couples or roommates. Participants never see these rules.</p>

      {rules.length === 0 ? (
        <p className="empty-box">No exclusion rules configured yet.</p>
      ) : (
        <ul className="stack-list">
          {rules.map((rule) => (
            <li key={rule.ruleKey} className="list-row">
              <span>
                <strong>{nameBySub.get(rule.memberA) ?? rule.memberA}</strong> ↔{' '}
                <strong>{nameBySub.get(rule.memberB) ?? rule.memberB}</strong>
              </span>
              {isOpen && (
                <button
                  type="button"
                  className="ghost-btn"
                  disabled={busy}
                  onClick={() => {
                    void handleRemove(rule.ruleKey);
                  }}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {isOpen && activeMembers.length >= 2 && (
        <form onSubmit={(e) => void handleAdd(e)} className="two-col" style={{ marginTop: 12 }}>
          <select
            aria-label="First participant"
            value={memberA || activeMembers[0]?.userSub || ''}
            onChange={(e) => {
              setMemberA(e.target.value);
            }}
          >
            {activeMembers.map((m) => (
              <option key={m.userSub} value={m.userSub}>
                {m.displayName}
              </option>
            ))}
          </select>
          <select
            aria-label="Second participant"
            value={memberB || activeMembers[1]?.userSub || ''}
            onChange={(e) => {
              setMemberB(e.target.value);
            }}
          >
            {activeMembers.map((m) => (
              <option key={m.userSub} value={m.userSub}>
                {m.displayName}
              </option>
            ))}
          </select>
          <button type="submit" className="secondary-btn" disabled={busy}>
            Add Off-Limits Pair
          </button>
        </form>
      )}

      {error && <p className="feedback-err">{error}</p>}
    </section>
  );
}

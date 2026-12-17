/**
 * Commit-and-reveal cryptographic fairness proof card.
 * Displays the SHA-256 commitment published at draw time, and lets the organizer
 * reveal the salt once the exchange completes so everyone can verify SHA-256 client-side.
 */
import { useState } from 'react';
import { revealCommitmentCall, type CommitmentRevealView } from '../api/client';

interface FairnessProofCardProps {
  readonly eventId: string;
  readonly status: string;
  readonly isOrganizer: boolean;
  readonly commitmentHash?: string | null;
  readonly onCompleted: () => Promise<void>;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function FairnessProofCard({
  eventId,
  status,
  isOrganizer,
  commitmentHash,
  onCompleted,
}: FairnessProofCardProps) {
  const [revealData, setRevealData] = useState<CommitmentRevealView | null>(null);
  const [computedHash, setComputedHash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!commitmentHash) {
    return null;
  }

  async function handleRevealAndVerify() {
    setBusy(true);
    setError(null);
    try {
      const res = await revealCommitmentCall(eventId);
      if (!res?.ok || !res.salt || !res.canonicalJson) {
        setError(res?.errorMessage ?? 'Could not reveal verification proof.');
        return;
      }
      setRevealData(res);
      const localHash = await sha256Hex(`${res.salt}:${res.canonicalJson}`);
      setComputedHash(localHash);
      if (status !== 'COMPLETED') {
        await onCompleted();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify commitment.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <h2>Fairness Proof (Commit &amp; Reveal)</h2>
        <span className="pill">SHA-256</span>
      </div>
      <p className="muted small">
        Published when the draw ran so nobody can alter assignments later:
      </p>
      <div className="empty-box" style={{ wordBreak: 'break-all', fontFamily: 'monospace' }}>
        {commitmentHash}
      </div>

      {(isOrganizer || status === 'COMPLETED') && !revealData && (
        <button
          type="button"
          className="ghost-btn"
          style={{ marginTop: 10 }}
          disabled={busy}
          onClick={() => void handleRevealAndVerify()}
        >
          {busy
            ? 'Verifying...'
            : status === 'COMPLETED'
              ? 'Verify SHA-256 Proof in Browser'
              : 'Reveal Final Proof (Exchange Day)'}
        </button>
      )}

      {revealData && computedHash && (
        <div style={{ marginTop: 10 }}>
          <p className={computedHash === commitmentHash ? 'feedback-ok' : 'feedback-err'}>
            {computedHash === commitmentHash
              ? 'Verified! Browser SHA-256(salt + assignments) matches the original commitment.'
              : 'Mismatch detected!'}
          </p>
          <div className="small muted" style={{ wordBreak: 'break-all' }}>
            <strong>Salt:</strong> <code>{revealData.salt}</code>
          </div>
        </div>
      )}

      {error && <p className="feedback-err">{error}</p>}
    </section>
  );
}

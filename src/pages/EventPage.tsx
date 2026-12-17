/**
 * Event workspace page: invite sharing, participant roster, private wishlist,
 * organizer exclusions & single-use draw (with Hall explanation), and private reveal.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  drawEventCall,
  getEventById,
  getEventMembersCall,
  listExclusionsCall,
  type DrawOutcomeView,
  type EventItem,
  type ExclusionRuleView,
  type MemberSummaryView,
} from '../api/client';
import { ExclusionEditor } from '../components/ExclusionEditor';
import { PrivateRevealCard } from '../components/PrivateRevealCard';
import { WishlistEditor } from '../components/WishlistEditor';

interface EventPageProps {
  readonly eventId: string;
  readonly userSub: string;
  readonly onBack: () => void;
}

export function EventPage({ eventId, userSub, onBack }: EventPageProps) {
  const [event, setEvent] = useState<EventItem | null>(null);
  const [members, setMembers] = useState<MemberSummaryView[]>([]);
  const [exclusions, setExclusions] = useState<ExclusionRuleView[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawing, setDrawing] = useState(false);
  const [drawOutcome, setDrawOutcome] = useState<DrawOutcomeView | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const ev = await getEventById(eventId);
      if (!ev) {
        setError('Event not found or you do not have access.');
        return;
      }
      setEvent(ev);
      const memberList = await getEventMembersCall(eventId);
      setMembers(memberList);

      if (ev.organizerSub === userSub) {
        const rules = await listExclusionsCall(eventId);
        setExclusions(rules);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load event.');
    } finally {
      setLoading(false);
    }
  }, [eventId, userSub]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  async function handleDraw() {
    setDrawing(true);
    setError(null);
    setDrawOutcome(null);
    try {
      const outcome = await drawEventCall(eventId);
      setDrawOutcome(outcome ?? null);
      if (outcome?.ok) {
        await loadWorkspace();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to draw names.');
    } finally {
      setDrawing(false);
    }
  }

  async function handleCopyInvite() {
    if (!event) return;
    const shareUrl = `${window.location.origin}/?invite=${encodeURIComponent(event.inviteCode)}`;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 2000);
  }

  if (loading) {
    return (
      <section className="card">
        <p className="muted">Loading event...</p>
      </section>
    );
  }

  if (!event) {
    return (
      <section className="card">
        <p className="feedback-err">{error ?? 'Event unavailable.'}</p>
        <button type="button" className="secondary-btn" onClick={onBack}>
          Back to Home
        </button>
      </section>
    );
  }

  const isOrganizer = event.organizerSub === userSub;
  const activeCount = members.filter((m) => m.status === 'ACTIVE').length;

  return (
    <div className="page-stack">
      <button type="button" className="ghost-btn" onClick={onBack}>
        ← All Exchanges
      </button>

      <section className="card">
        <div className="section-header">
          <h1>{event.name}</h1>
          <span className="pill">{event.status}</span>
        </div>
        <p className="muted">
          Budget:{' '}
          <strong>
            {event.budgetAmount} {event.currency}
          </strong>{' '}
          • Exchange: <strong>{event.exchangeDate}</strong>
        </p>

        {event.status === 'OPEN' && (
          <div className="invite-box">
            <div>
              <div className="small muted">Invite Code</div>
              <strong className="invite-code">{event.inviteCode}</strong>
            </div>
            <button type="button" className="secondary-btn" onClick={() => void handleCopyInvite()}>
              {copied ? 'Copied Link!' : 'Copy Invite Link'}
            </button>
          </div>
        )}
      </section>

      {event.status === 'DRAWN' && (
        <PrivateRevealCard
          eventId={event.id}
          budgetAmount={event.budgetAmount}
          currency={event.currency}
        />
      )}

      <section className="card">
        <div className="section-header">
          <h2>Participants ({activeCount}/50)</h2>
        </div>
        <ul className="stack-list">
          {members.map((m) => (
            <li key={m.userSub} className="list-row">
              <span>
                {m.displayName}{' '}
                {m.userSub === event.organizerSub && <em className="muted">(Host)</em>}
              </span>
              <span className={m.status === 'ACTIVE' ? 'badge badge-ok' : 'badge badge-warn'}>
                {m.status}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <WishlistEditor
        eventId={event.id}
        userSub={userSub}
        budgetAmount={event.budgetAmount}
        currency={event.currency}
      />

      {isOrganizer && (
        <>
          <ExclusionEditor
            eventId={event.id}
            isOpen={event.status === 'OPEN'}
            members={members}
            rules={exclusions}
            onChanged={loadWorkspace}
          />

          <section className="card">
            <div className="section-header">
              <h2>Organizer Draw Control</h2>
              <span className="pill">Blind Host</span>
            </div>
            <p className="muted">
              Running the draw assigns everyone once atomically. Even you as organizer cannot view
              who drew whom.
            </p>
            {event.status === 'OPEN' ? (
              <button
                type="button"
                className="primary-btn"
                disabled={drawing || activeCount < 2}
                onClick={() => void handleDraw()}
              >
                {drawing ? 'Drawing Names...' : 'Draw Names (Runs Once)'}
              </button>
            ) : (
              <p className="feedback-ok">
                Draw completed! Re-draws are locked so assignments stay fair.
              </p>
            )}

            {drawOutcome && !drawOutcome.ok && drawOutcome.infeasible && (
              <div className="infeasible-box">
                <strong>Why can&apos;t we draw?</strong>
                <p>{drawOutcome.explanation}</p>
                <p className="small muted">
                  Remove at least one exclusion involving these participants and try again.
                </p>
              </div>
            )}

            {drawOutcome && !drawOutcome.ok && !drawOutcome.infeasible && (
              <p className="feedback-err">{drawOutcome.errorMessage}</p>
            )}
          </section>
        </>
      )}

      {error && <p className="feedback-err card">{error}</p>}
    </div>
  );
}

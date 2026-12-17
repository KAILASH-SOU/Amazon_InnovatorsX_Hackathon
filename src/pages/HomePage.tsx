/**
 * Home dashboard page: create an event, join via invite code/link, or open an existing exchange.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { createEventCall, joinEventCall, listMyEvents, type EventItem } from '../api/client';
import { NotificationBanner } from '../components/NotificationBanner';

interface HomePageProps {
  readonly initialInviteCode: string;
  readonly onOpenEvent: (eventId: string) => void;
}

export function HomePage({ initialInviteCode, onOpenEvent }: HomePageProps) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Join form
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const [joinDisplayName, setJoinDisplayName] = useState('');
  const [joining, setJoining] = useState(false);

  // Create form
  const [name, setName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [budgetAmount, setBudgetAmount] = useState('35');
  const [currency, setCurrency] = useState('USD');
  const [exchangeDate, setExchangeDate] = useState('2026-12-25');
  const [privacyLevel, setPrivacyLevel] = useState<'MINIMAL' | 'BALANCED' | 'FULL_REDRAW'>(
    'BALANCED',
  );
  const [avoidMutualPairs, setAvoidMutualPairs] = useState(true);
  const [creating, setCreating] = useState(false);

  async function refreshEvents() {
    try {
      const list = await listMyEvents();
      setEvents(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshEvents();
  }, []);

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    setJoining(true);
    setError(null);
    try {
      const res = await joinEventCall(inviteCode.trim(), joinDisplayName.trim());
      if (!res?.ok || !res.eventId) {
        setError(res?.errorMessage ?? 'Could not join event.');
        return;
      }
      await refreshEvents();
      onOpenEvent(res.eventId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join event.');
    } finally {
      setJoining(false);
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const parsedBudget = Number(budgetAmount);
    if (!Number.isFinite(parsedBudget) || parsedBudget <= 0) {
      setError('Enter a valid positive budget amount.');
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const res = await createEventCall({
        name: name.trim(),
        budgetAmount: parsedBudget,
        currency: currency.trim().toUpperCase(),
        exchangeDate,
        defaultPrivacyLevel: privacyLevel,
        avoidMutualPairs,
        displayName: displayName.trim(),
      });
      if (!res?.ok || !res.eventId) {
        setError(res?.errorMessage ?? 'Could not create event.');
        return;
      }
      await refreshEvents();
      onOpenEvent(res.eventId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create event.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page-stack">
      <NotificationBanner />
      {error && <p className="feedback-err card">{error}</p>}

      <section className="card">
        <h2>My Exchanges</h2>
        {loading ? (
          <p className="muted">Loading your events...</p>
        ) : events.length === 0 ? (
          <p className="empty-box">
            No exchanges yet. Join with an invite code or create one below.
          </p>
        ) : (
          <ul className="stack-list">
            {events.map((ev) => (
              <li key={ev.id} className="list-row">
                <div>
                  <strong>{ev.name}</strong>
                  <div className="muted small">
                    {ev.budgetAmount} {ev.currency} • {ev.exchangeDate} • {ev.status}
                  </div>
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    onOpenEvent(ev.id);
                  }}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Join with Invite Code</h2>
        <form onSubmit={(e) => void handleJoin(e)} className="form-grid">
          <label>
            Invite Code
            <input
              type="text"
              value={inviteCode}
              onChange={(e) => {
                setInviteCode(e.target.value.toUpperCase());
              }}
              placeholder="e.g., X7K9P2M4QA"
              required
            />
          </label>
          <label>
            Your Display Name
            <input
              type="text"
              value={joinDisplayName}
              onChange={(e) => {
                setJoinDisplayName(e.target.value);
              }}
              placeholder="How friends know you"
              maxLength={50}
              required
            />
          </label>
          <button type="submit" className="secondary-btn" disabled={joining}>
            {joining ? 'Joining...' : 'Join Exchange'}
          </button>
        </form>
      </section>

      <section className="card">
        <h2>Create New Exchange</h2>
        <form onSubmit={(e) => void handleCreate(e)} className="form-grid">
          <label>
            Event Name
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              placeholder="Cross-City Christmas 2026"
              maxLength={80}
              required
            />
          </label>
          <label>
            Your Display Name (Organizer plays blindly too)
            <input
              type="text"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
              }}
              placeholder="e.g., Kailash"
              maxLength={50}
              required
            />
          </label>
          <div className="two-col">
            <label>
              Budget
              <input
                type="number"
                min="1"
                step="0.01"
                value={budgetAmount}
                onChange={(e) => {
                  setBudgetAmount(e.target.value);
                }}
                required
              />
            </label>
            <label>
              Currency
              <input
                type="text"
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value.toUpperCase());
                }}
                maxLength={6}
                required
              />
            </label>
          </div>
          <div className="two-col">
            <label>
              Exchange Date
              <input
                type="date"
                value={exchangeDate}
                onChange={(e) => {
                  setExchangeDate(e.target.value);
                }}
                required
              />
            </label>
            <label>
              Dropout Repair Privacy
              <select
                value={privacyLevel}
                onChange={(e) => {
                  setPrivacyLevel(e.target.value as 'MINIMAL' | 'BALANCED' | 'FULL_REDRAW');
                }}
              >
                <option value="BALANCED">Balanced (Minimal + Decoys)</option>
                <option value="MINIMAL">Minimal Changes</option>
                <option value="FULL_REDRAW">Full Redraw</option>
              </select>
            </label>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={avoidMutualPairs}
              onChange={(e) => {
                setAvoidMutualPairs(e.target.checked);
              }}
            />
            Avoid mutual pairs (A ↔ B) when possible
          </label>
          <button type="submit" className="primary-btn" disabled={creating}>
            {creating ? 'Creating...' : 'Create Secret Santa Event'}
          </button>
        </form>
      </section>
    </div>
  );
}

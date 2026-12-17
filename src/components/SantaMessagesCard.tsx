/**
 * Anonymous Santa <-> Giftee Q&A component.
 * Lets participants message their assigned giftee (as Santa) or reply to their own Secret Santa (as Giftee)
 * without revealing the Santa's identity.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { getSantaThreadCall, sendSantaMessageCall, type SantaMessageView } from '../api/client';

interface SantaMessagesCardProps {
  readonly eventId: string;
}

export function SantaMessagesCard({ eventId }: SantaMessagesCardProps) {
  const [role, setRole] = useState<'SANTA' | 'GIFTEE'>('SANTA');
  const [counterpartLabel, setCounterpartLabel] = useState<string>('');
  const [messages, setMessages] = useState<SantaMessageView[]>([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadThread = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const thread = await getSantaThreadCall(eventId, role);
      if (!thread.ok) {
        setError(thread.errorMessage ?? 'Could not load messages.');
      } else {
        setCounterpartLabel(thread.counterpartLabel ?? '');
        setMessages(thread.messages);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messages.');
    } finally {
      setLoading(false);
    }
  }, [eventId, role]);

  useEffect(() => {
    void loadThread();
  }, [loadThread]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const clean = body.trim();
    if (!clean) return;
    setSending(true);
    setError(null);
    try {
      const res = await sendSantaMessageCall(eventId, role, clean);
      if (!res?.ok) {
        setError(res?.errorMessage ?? 'Could not send message.');
        return;
      }
      setBody('');
      await loadThread();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card">
      <div className="section-header">
        <h2>Anonymous Q&amp;A</h2>
        <span className="pill">Identity Hidden</span>
      </div>

      <div className="row-actions" style={{ marginBottom: 10 }}>
        <button
          type="button"
          className={role === 'SANTA' ? 'primary-btn' : 'ghost-btn'}
          onClick={() => {
            setRole('SANTA');
          }}
        >
          Ask My Giftee
        </button>
        <button
          type="button"
          className={role === 'GIFTEE' ? 'primary-btn' : 'ghost-btn'}
          onClick={() => {
            setRole('GIFTEE');
          }}
        >
          Reply to My Santa
        </button>
      </div>

      <p className="muted small">
        {role === 'SANTA'
          ? `Chatting anonymously as "Your Secret Santa" with ${counterpartLabel || 'your giftee'}.`
          : 'Chatting with your Secret Santa (their identity stays hidden).'}
      </p>

      {loading ? (
        <p className="muted small">Loading messages...</p>
      ) : messages.length === 0 ? (
        <p className="empty-box">
          No messages yet. Ask about sizing, allergies, or delivery timing!
        </p>
      ) : (
        <ul className="stack-list">
          {messages.map((m) => (
            <li key={m.messageId} className="list-row">
              <div>
                <strong className="small">
                  {m.senderRole === 'SANTA' ? 'Secret Santa' : 'Giftee'}
                </strong>
                <div>{m.body}</div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={(e) => void handleSend(e)} className="form-grid" style={{ marginTop: 10 }}>
        <input
          type="text"
          aria-label="Anonymous message text"
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
          }}
          placeholder="Write an anonymous message..."
          maxLength={500}
          required
        />
        <button type="submit" className="secondary-btn" disabled={sending}>
          {sending ? 'Sending...' : 'Send Anonymous Message'}
        </button>
      </form>

      {error && <p className="feedback-err">{error}</p>}
    </section>
  );
}

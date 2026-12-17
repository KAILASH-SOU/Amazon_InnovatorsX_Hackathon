/**
 * Private Secret Santa reveal card.
 * Fetches ONLY the signed-in caller's assigned giftee and that giftee's wishlist.
 */
import { useState } from 'react';
import {
  getGifteeWishlistCall,
  getMyAssignmentCall,
  markGiftSentCall,
  type AssignmentView,
  type GifteeWishlistView,
} from '../api/client';

interface PrivateRevealCardProps {
  readonly eventId: string;
  readonly budgetAmount: number;
  readonly currency: string;
}

export function PrivateRevealCard({ eventId, budgetAmount, currency }: PrivateRevealCardProps) {
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [assignment, setAssignment] = useState<AssignmentView | null>(null);
  const [wishlist, setWishlist] = useState<GifteeWishlistView | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleReveal() {
    setLoading(true);
    setError(null);
    try {
      const [assignRes, wishRes] = await Promise.all([
        getMyAssignmentCall(eventId),
        getGifteeWishlistCall(eventId),
      ]);
      if (!assignRes?.ok || !assignRes.drawn) {
        setError(assignRes?.errorMessage ?? 'Assignment is not ready yet.');
        return;
      }
      setAssignment(assignRes);
      setWishlist(wishRes ?? null);
      setRevealed(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reveal assignment.');
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleGiftSent() {
    if (!assignment) return;
    const next = !assignment.giftSent;
    try {
      const res = await markGiftSentCall(eventId, next);
      if (res?.ok) {
        setAssignment({ ...assignment, giftSent: res.giftSent ?? next });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update gift status.');
    }
  }

  return (
    <section className="card reveal-card">
      <div className="section-header">
        <h2>Your Secret Assignment</h2>
        <span className="pill">Private to You</span>
      </div>

      {!revealed ? (
        <div className="envelope-box">
          <p>Tap below when nobody is looking over your shoulder.</p>
          <button
            type="button"
            className="primary-btn"
            disabled={loading}
            onClick={() => void handleReveal()}
          >
            {loading ? 'Opening envelope...' : 'Reveal My Giftee'}
          </button>
        </div>
      ) : (
        <div className="revealed-panel">
          <p className="muted small">You are Secret Santa for:</p>
          <div className="giftee-name">{assignment?.receiverDisplayName ?? 'Participant'}</div>

          <div className="row-actions">
            <button
              type="button"
              className={assignment?.giftSent ? 'secondary-btn' : 'primary-btn'}
              onClick={() => void handleToggleGiftSent()}
            >
              {assignment?.giftSent ? 'Gift Marked as Sent' : 'Mark Gift Sent'}
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                setRevealed(false);
              }}
            >
              Hide
            </button>
          </div>

          <div className="divider" />
          <h3>Their Wishlist</h3>
          {wishlist?.items && wishlist.items.length > 0 ? (
            <ul className="stack-list">
              {wishlist.items.map((item, idx) => (
                <li key={`${item.title}-${String(idx)}`} className="list-row">
                  <div>
                    <strong>{item.title}</strong>
                    {item.approxPrice !== undefined && (
                      <span
                        className={
                          item.approxPrice <= budgetAmount ? 'badge badge-ok' : 'badge badge-warn'
                        }
                      >
                        ~{item.approxPrice} {currency}
                      </span>
                    )}
                    {item.note && <div className="muted small">{item.note}</div>}
                    {item.url && (
                      <div className="small">
                        <a href={item.url} target="_blank" rel="noopener noreferrer">
                          Open gift link
                        </a>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-box">They have not added wishlist items yet.</p>
          )}

          {wishlist?.shippingNote && (
            <div className="shipping-box">
              <strong>Shipping Note:</strong>
              <p>{wishlist.shippingNote}</p>
            </div>
          )}
        </div>
      )}

      {error && <p className="feedback-err">{error}</p>}
    </section>
  );
}

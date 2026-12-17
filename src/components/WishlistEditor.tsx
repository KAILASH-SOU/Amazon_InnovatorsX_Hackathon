/**
 * Owner-only wishlist and shipping-note editor.
 * Validates http/https URLs before saving so unsafe links never enter storage.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { getMyWishlist, saveMyWishlist, type WishlistItemDraft } from '../api/client';

interface WishlistEditorProps {
  readonly eventId: string;
  readonly userSub: string;
  readonly budgetAmount: number;
  readonly currency: string;
}

function isValidHttpUrl(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function WishlistEditor({ eventId, userSub, budgetAmount, currency }: WishlistEditorProps) {
  const [items, setItems] = useState<WishlistItemDraft[]>([]);
  const [shippingNote, setShippingNote] = useState('');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [approxPrice, setApproxPrice] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const state = { cancelled: false };
    void (async () => {
      try {
        const loaded = await getMyWishlist(eventId, userSub);
        if (!state.cancelled) {
          setItems(loaded.items);
          setShippingNote(loaded.shippingNote);
        }
      } catch (err) {
        if (!state.cancelled) {
          setErrorMessage(err instanceof Error ? err.message : 'Failed to load wishlist.');
        }
      } finally {
        if (!state.cancelled) setLoading(false);
      }
    })();
    return () => {
      state.cancelled = true;
    };
  }, [eventId, userSub]);

  async function persist(nextItems: WishlistItemDraft[], nextShippingNote: string) {
    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await saveMyWishlist(eventId, userSub, nextItems, nextShippingNote);
      setStatusMessage('Wishlist saved privately (visible only to you and your Santa).');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save wishlist.');
    } finally {
      setSaving(false);
    }
  }

  function handleAddItem(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMessage('Item title is required.');
      return;
    }
    if (!isValidHttpUrl(url)) {
      setErrorMessage('Link must start with http:// or https://');
      return;
    }

    const parsedPrice = approxPrice.trim() ? Number(approxPrice) : undefined;
    if (parsedPrice !== undefined && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      setErrorMessage('Approximate price must be a positive number.');
      return;
    }

    const nextItems: WishlistItemDraft[] = [
      ...items,
      {
        title: cleanTitle,
        url: url.trim() || undefined,
        approxPrice: parsedPrice,
        note: note.trim() || undefined,
      },
    ];
    setItems(nextItems);
    setTitle('');
    setUrl('');
    setApproxPrice('');
    setNote('');
    void persist(nextItems, shippingNote);
  }

  function handleRemoveItem(index: number) {
    const nextItems = items.filter((_, i) => i !== index);
    setItems(nextItems);
    void persist(nextItems, shippingNote);
  }

  if (loading) {
    return (
      <section className="card">
        <h2>My Private Wishlist</h2>
        <p className="muted">Loading your wishlist...</p>
      </section>
    );
  }

  return (
    <section className="card">
      <div className="section-header">
        <h2>My Private Wishlist</h2>
        <span className="pill">
          Budget: {budgetAmount} {currency}
        </span>
      </div>
      <p className="muted">Only you and the person who draws you can see this.</p>

      {items.length === 0 ? (
        <p className="empty-box">No items yet. Add 2–3 gift ideas below so your Santa has clues!</p>
      ) : (
        <ul className="stack-list">
          {items.map((item, idx) => (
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
                      View gift link
                    </a>
                  </div>
                )}
              </div>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  handleRemoveItem(idx);
                }}
                disabled={saving}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={handleAddItem} className="form-grid">
        <label>
          Gift idea *
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            placeholder="e.g., Pour-over coffee kettle"
            maxLength={120}
            required
          />
        </label>
        <div className="two-col">
          <label>
            Link (optional http/https)
            <input
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
              }}
              placeholder="https://..."
              maxLength={500}
            />
          </label>
          <label>
            Approx price ({currency})
            <input
              type="number"
              min="0"
              step="0.01"
              value={approxPrice}
              onChange={(e) => {
                setApproxPrice(e.target.value);
              }}
              placeholder={String(budgetAmount)}
            />
          </label>
        </div>
        <label>
          Size / color / preference note
          <input
            type="text"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
            placeholder="e.g., Matte black, size M"
            maxLength={300}
          />
        </label>
        <button type="submit" className="secondary-btn" disabled={saving}>
          Add Wishlist Item
        </button>
      </form>

      <div className="divider" />

      <label>
        Private Shipping Address / Delivery Note
        <textarea
          rows={2}
          value={shippingNote}
          onChange={(e) => {
            setShippingNote(e.target.value);
          }}
          placeholder="Street address, apartment #, or delivery instructions..."
          maxLength={400}
        />
      </label>
      <button
        type="button"
        className="primary-btn"
        style={{ marginTop: 8 }}
        disabled={saving}
        onClick={() => {
          void persist(items, shippingNote);
        }}
      >
        {saving ? 'Saving...' : 'Save Shipping Note'}
      </button>

      {statusMessage && <p className="feedback-ok">{statusMessage}</p>}
      {errorMessage && <p className="feedback-err">{errorMessage}</p>}
    </section>
  );
}

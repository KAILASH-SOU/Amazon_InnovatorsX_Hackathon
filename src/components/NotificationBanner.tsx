/**
 * Displays neutral in-app notifications (e.g., "Your assignment was updated.")
 * scoped strictly to the signed-in recipient.
 */
import { useEffect, useState } from 'react';
import { listMyNotifications, markNotificationRead, type NotificationItem } from '../api/client';

interface NotificationBannerProps {
  readonly eventId?: string;
}

export function NotificationBanner({ eventId }: NotificationBannerProps) {
  const [notices, setNotices] = useState<NotificationItem[]>([]);

  useEffect(() => {
    const state = { cancelled: false };
    void (async () => {
      try {
        const unread = await listMyNotifications();
        if (!state.cancelled) {
          setNotices(eventId ? unread.filter((n) => n.eventId === eventId) : unread);
        }
      } catch {
        // Non-blocking banner
      }
    })();
    return () => {
      state.cancelled = true;
    };
  }, [eventId]);

  if (notices.length === 0) {
    return null;
  }

  async function handleDismiss(item: NotificationItem) {
    setNotices((prev) => prev.filter((n) => n.notificationId !== item.notificationId));
    try {
      await markNotificationRead(item.recipientSub, item.notificationId);
    } catch {
      // Best-effort mark read
    }
  }

  return (
    <section className="card notice-banner" aria-live="polite">
      <div className="section-header">
        <strong>Updates</strong>
        <span className="pill">{notices.length} new</span>
      </div>
      <ul className="stack-list">
        {notices.map((n) => (
          <li key={n.notificationId} className="list-row">
            <span>{n.message}</span>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                void handleDismiss(n);
              }}
            >
              Dismiss
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

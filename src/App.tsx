/**
 * Root React component integrating Cognito Authenticator, mobile-first routing, and public /lab Draw Lab.
 */
import { useEffect, useState } from 'react';
import { Authenticator } from '@aws-amplify/ui-react';
import { isAmplifyConfigured } from './lib/amplifyConfig';
import { DrawLabPage } from './pages/DrawLabPage';
import { EventPage } from './pages/EventPage';
import { HomePage } from './pages/HomePage';

function getInitialInviteFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  return (params.get('invite') ?? '').toUpperCase();
}

function isLabPath(): boolean {
  return window.location.pathname === '/lab' || window.location.hash === '#/lab';
}

export function App() {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showLab, setShowLab] = useState<boolean>(isLabPath);
  const [initialInvite] = useState<string>(getInitialInviteFromUrl);

  useEffect(() => {
    const syncRoute = () => {
      setShowLab(isLabPath());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    document.title = showLab ? 'Draw Lab | Secret Santa, Sorted' : 'Secret Santa, Sorted';
  }, [showLab]);

  function openLab() {
    window.history.pushState({}, '', '/lab');
    setShowLab(true);
  }

  function exitLab() {
    window.history.pushState({}, '', '/');
    setShowLab(false);
  }

  if (showLab) {
    return (
      <div className="app-shell">
        <a href="#main-content" className="skip-link visually-hidden">
          Skip to main content
        </a>
        <header className="top-bar">
          <strong className="brand">Secret Santa, Sorted</strong>
          <button type="button" className="ghost-btn" onClick={exitLab}>
            Back to Sign In / App
          </button>
        </header>
        <main id="main-content" tabIndex={-1}>
          <DrawLabPage onExitLab={exitLab} />
        </main>
      </div>
    );
  }

  if (!isAmplifyConfigured) {
    return (
      <main id="main-content" className="app-shell" tabIndex={-1}>
        <section className="card">
          <h1>Secret Santa, Sorted</h1>
          <p>
            Amplify backend outputs (<code>amplify_outputs.json</code>) are not present yet.
          </p>
          <p>
            Run <code>npx ampx sandbox</code> locally or connect this repository in the AWS Amplify
            Console to activate Cognito and AppSync.
          </p>
          <button type="button" className="primary-btn" onClick={openLab}>
            Open Public Draw Lab (/lab)
          </button>
        </section>
      </main>
    );
  }

  return (
    <Authenticator>
      {({ signOut, user }) => {
        const userSub = user?.userId ?? '';
        return (
          <div className="app-shell">
            <a href="#main-content" className="skip-link visually-hidden">
              Skip to main content
            </a>
            <header className="top-bar">
              <div>
                <strong className="brand">Secret Santa, Sorted</strong>
                <div className="small muted">{user?.signInDetails?.loginId ?? ''}</div>
              </div>
              <nav aria-label="Primary" className="row-actions">
                <button type="button" className="ghost-btn" onClick={openLab}>
                  Draw Lab
                </button>
                <button type="button" className="ghost-btn" onClick={signOut}>
                  Sign out
                </button>
              </nav>
            </header>

            <main id="main-content" tabIndex={-1}>
              {selectedEventId ? (
                <EventPage
                  eventId={selectedEventId}
                  userSub={userSub}
                  onBack={() => {
                    setSelectedEventId(null);
                  }}
                />
              ) : (
                <HomePage
                  initialInviteCode={initialInvite}
                  onOpenEvent={(eventId) => {
                    setSelectedEventId(eventId);
                  }}
                />
              )}
            </main>
          </div>
        );
      }}
    </Authenticator>
  );
}

export default App;

/**
 * Root React component integrating Cognito Authenticator and mobile-first vertical slice routing.
 */
import { useState } from 'react';
import { Authenticator } from '@aws-amplify/ui-react';
import { isAmplifyConfigured } from './lib/amplifyConfig';
import { EventPage } from './pages/EventPage';
import { HomePage } from './pages/HomePage';

function getInitialInviteFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  return (params.get('invite') ?? '').toUpperCase();
}

export function App() {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [initialInvite] = useState<string>(getInitialInviteFromUrl);

  if (!isAmplifyConfigured) {
    return (
      <main className="app-shell">
        <section className="card">
          <h1>Secret Santa, Sorted</h1>
          <p>
            Amplify backend outputs (<code>amplify_outputs.json</code>) are not present yet.
          </p>
          <p>
            Run <code>npx ampx sandbox</code> locally or connect this repository in the AWS Amplify
            Console to activate Cognito and AppSync.
          </p>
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
            <header className="top-bar">
              <div>
                <strong className="brand">Secret Santa, Sorted</strong>
                <div className="small muted">{user?.signInDetails?.loginId ?? ''}</div>
              </div>
              <button type="button" className="ghost-btn" onClick={signOut}>
                Sign out
              </button>
            </header>

            <main>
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

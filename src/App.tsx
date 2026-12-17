/**
 * Root React component providing Phase 2 Cognito sign-in verification.
 * Falls back cleanly with setup instructions when amplify_outputs.json has not been generated yet.
 */
import { Authenticator } from '@aws-amplify/ui-react';
import { isAmplifyConfigured } from './lib/amplifyConfig';

export function App() {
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
            Console to activate Cognito sign-in.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <Authenticator>
        {({ signOut, user }) => (
          <section className="card">
            <h1>Secret Santa, Sorted</h1>
            <p>
              Signed in as{' '}
              <strong>{user?.signInDetails?.loginId ?? user?.username ?? 'Participant'}</strong>
            </p>
            <p>Phase 2 Cognito + Amplify Gen 2 deployment is live.</p>
            <button type="button" className="primary-btn" onClick={signOut}>
              Sign out
            </button>
          </section>
        )}
      </Authenticator>
    </main>
  );
}

export default App;

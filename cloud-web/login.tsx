/**
 * Portable Parts Cloud: sign in or create an account with WorkOS AuthKit (plan §6). Static page on
 * Pages. Both buttons post a plain form to /api/auth/start, which sends the browser to the WorkOS
 * sign-in page; WorkOS sends it back to /api/auth/callback, which starts the session and opens My parts.
 * A new account needs the invitation code until launch (owner, 2026-12-15).
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './cloud.css';
import { me } from '../src/cloud/api';
import { Header } from './shell';

/** What /api/auth/* sends back as ?error=. */
const PROBLEMS: Record<string, string> = {
  invite: 'That invitation code isn’t right.',
  'invite-needed': 'There’s no account for that sign-in yet. Enter your invitation code to create one.',
  expired: 'That sign-in took too long or was already used. Try again.',
  signin: 'Sign-in didn’t finish. Try again.',
  busy: 'Too many attempts. Wait a minute and try again.',
  unavailable: 'Sign-in isn’t available right now. Try again later.',
};

function LoginPage() {
  const params = new URLSearchParams(location.search);
  const problem = params.get('error') ?? '';
  const [creating, setCreating] = useState(location.pathname.startsWith('/signup') || problem === 'invite' || problem === 'invite-needed');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void me().then((m) => {
      if (m) location.replace('/');
    });
    // Back from the WorkOS page with the browser's back button: the form can be used again.
    const reset = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false); };
    addEventListener('pageshow', reset);
    return () => removeEventListener('pageshow', reset);
  }, []);

  return (
    <>
      <Header />
      <main>
        <div class="wrap narrow">
          <h1>{creating ? 'Create an account' : 'Sign in'}</h1>
          <p class="lede">{creating ? 'Keep your Portable Parts in one place and share them with a short link.' : 'Welcome back. Your parts are waiting.'}</p>
          {PROBLEMS[problem] && (
            <p class="error" role="alert" data-testid="auth-error">
              {PROBLEMS[problem]}
            </p>
          )}
          <form class="card" method="post" action="/api/auth/start" onSubmit={() => setBusy(true)} data-testid="signin-form">
            <p class="signin-methods">Continue with Google, Microsoft, GitHub or a code sent to your email.</p>
            {creating && (
              <label>
                Invitation code
                <input name="invite" autocomplete="off" required autofocus data-testid="invite-code" />
                <small>Accounts are invite-only while the cloud is in testing.</small>
              </label>
            )}
            <button class="btn primary" type="submit" disabled={busy} data-testid="signin-continue">
              {busy ? 'One moment…' : creating ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p class="switch">
            {creating ? 'Already have an account?' : 'New here?'}{' '}
            <button type="button" class="link" onClick={() => setCreating(!creating)} data-testid={creating ? 'tab-signin' : 'tab-signup'}>
              {creating ? 'Sign in' : 'Create an account with an invitation code'}
            </button>
          </p>
        </div>
      </main>
    </>
  );
}

render(<LoginPage />, document.getElementById('root')!);

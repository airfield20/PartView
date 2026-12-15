/**
 * Portable Parts Cloud: sign in or create an account with WorkOS AuthKit (plan §6). Static page on
 * Pages. Both buttons post a plain form to /api/auth/start, which sends the browser to the WorkOS
 * page (Create account opens its sign-up screen); WorkOS sends it back to /api/auth/callback, which
 * starts the session and opens My parts. Anyone may create an account (owner, 2026-12-15).
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './cloud.css';
import { me } from '../src/cloud/api';
import { Header } from './shell';

/** What /api/auth/* sends back as ?error=. */
const PROBLEMS: Record<string, string> = {
  expired: 'That sign-in took too long or was already used. Try again.',
  signin: 'Sign-in didn’t finish. Try again.',
  busy: 'Too many attempts. Wait a minute and try again.',
  unavailable: 'Sign-in isn’t available right now. Try again later.',
};

function LoginPage() {
  const problem = new URLSearchParams(location.search).get('error') ?? '';
  const creating = location.pathname.startsWith('/signup');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void me().then((m) => {
      if (m) location.replace('/');
    });
    // Back from the WorkOS page with the browser's back button: the buttons work again.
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
          <p class="lede">Keep your Portable Parts in one place and share them with a short link.</p>
          {PROBLEMS[problem] && (
            <p class="error" role="alert" data-testid="auth-error">
              {PROBLEMS[problem]}
            </p>
          )}
          {/* Disabled after the browser has read the form: a disabled submit button's signup=1 would be left out. */}
          <form class="card" method="post" action="/api/auth/start" onSubmit={() => setTimeout(() => setBusy(true))} data-testid="signin-form">
            <p class="signin-methods">Continue with a code sent to your email. No password needed.</p>
            <div class="signin-buttons">
              <button class={`btn ${creating ? '' : 'primary'}`} type="submit" disabled={busy} data-testid="signin-continue">
                Sign in
              </button>
              <button class={`btn ${creating ? 'primary' : ''}`} type="submit" name="signup" value="1" disabled={busy} data-testid="signup-continue">
                Create account
              </button>
            </div>
          </form>
        </div>
      </main>
    </>
  );
}

render(<LoginPage />, document.getElementById('root')!);

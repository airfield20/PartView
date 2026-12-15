/**
 * Portable Parts Cloud: sign in or create an account (temporary username and password until
 * WorkOS, plan §6). Static page on Pages; talks to /api/auth/*.
 */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './cloud.css';
import { login, me, signup } from '../src/cloud/api';
import { Header } from './shell';

/** Only go back to a page on this site after signing in. */
function nextPage(): string {
  const next = new URLSearchParams(location.search).get('next') ?? '/';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

function LoginPage() {
  const [mode, setMode] = useState<'signin' | 'signup'>(location.pathname.startsWith('/signup') ? 'signup' : 'signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void me().then((m) => {
      if (m) location.replace(nextPage());
    });
  }, []);

  const submit = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'signin') await login(username.trim(), password);
      else await signup(username.trim(), password, code.trim());
      location.replace(nextPage());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  const signupMode = mode === 'signup';
  return (
    <>
      <Header />
      <main>
        <div class="wrap narrow">
          <h1>{signupMode ? 'Create an account' : 'Sign in'}</h1>
          <p class="lede">{signupMode ? 'Keep your Portable Parts in one place and share them with a short link.' : 'Welcome back. Your parts are waiting.'}</p>
          <div class="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={!signupMode} class={`btn ${!signupMode ? 'on' : ''}`} onClick={() => setMode('signin')}>
              Sign in
            </button>
            <button type="button" role="tab" aria-selected={signupMode} class={`btn ${signupMode ? 'on' : ''}`} onClick={() => setMode('signup')} data-testid="tab-signup">
              Create account
            </button>
          </div>
          {error && (
            <p class="error" role="alert" data-testid="auth-error">
              {error}
            </p>
          )}
          <form class="card" onSubmit={(e) => void submit(e)}>
            <label>
              Username
              <input name="username" autocomplete="username" required minLength={3} maxLength={32} pattern="[A-Za-z0-9_\-]{3,32}" value={username} onInput={(e) => setUsername(e.currentTarget.value)} autofocus />
            </label>
            <label>
              Password
              <input name="password" type="password" autocomplete={signupMode ? 'new-password' : 'current-password'} required minLength={8} maxLength={200} value={password} onInput={(e) => setPassword(e.currentTarget.value)} />
            </label>
            {signupMode && (
              <label>
                Sign-up code
                <input name="code" autocomplete="off" required value={code} onInput={(e) => setCode(e.currentTarget.value)} />
                <small>Accounts are invite-only while the cloud is in testing.</small>
              </label>
            )}
            <button class="btn primary" type="submit" disabled={busy}>
              {busy ? 'One moment…' : signupMode ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p class="note">Testing version: accounts and parts made now will be deleted before launch.</p>
        </div>
      </main>
    </>
  );
}

render(<LoginPage />, document.getElementById('root')!);

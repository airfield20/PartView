/** The cloud screens' shared header. */
import { logout } from '../src/cloud/api';

export function Header({ username, wide = false }: { username?: string; wide?: boolean }) {
  return (
    <header class="top">
      <div class={wide ? 'wrap wide' : 'wrap'}>
        <a class="logo" href="/">
          <img src="/brand/logo.webp" width="30" height="30" alt="" />
          <span>
            Portable Parts <em>Cloud</em>
          </span>
        </a>
        {username && (
          <div class="account">
            <span class="who">{username}</span>
            <button
              class="btn quiet"
              type="button"
              onClick={async () => {
                await logout().catch(() => undefined);
                location.replace('/login');
              }}
              data-testid="sign-out"
            >
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

/** The cloud screens' shared header. */
import { logout } from '../src/cloud/api';

export function Header({ username, wide = false }: { username?: string; wide?: boolean }) {
  return (
    <header class="top">
      <div class={wide ? 'wrap wide' : 'wrap'}>
        <a class="logo" href="/">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 21 7v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          </svg>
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

import { describe, expect, it } from 'vitest';
import { embedCode, embedSrc, fullAppUrl, isEmbedUrl } from '../../src/share/embed';

describe('embeds (M12, spec: Embedding)', () => {
  it('knows the embed view by its ?embed query', () => {
    expect(isEmbedUrl('?embed')).toBe(true);
    expect(isEmbedUrl('?slow&embed')).toBe(true);
    expect(isEmbedUrl('?embed=1')).toBe(true);
    expect(isEmbedUrl('')).toBe(false);
    expect(isEmbedUrl('?embedded')).toBe(false);
  });

  it('makes the embed address from the page and the package fragment, keeping other query parameters once', () => {
    expect(embedSrc('https://a.io/p/PortableParts.ppart.html#1.old', '1.abc')).toBe('https://a.io/p/PortableParts.ppart.html?embed#1.abc');
    expect(embedSrc('https://a.io/PortableParts.ppart.html?perf', '1.abc')).toBe('https://a.io/PortableParts.ppart.html?perf&embed#1.abc');
    expect(embedSrc('https://a.io/PortableParts.ppart.html?embed', '1.abc')).toBe('https://a.io/PortableParts.ppart.html?embed#1.abc');
  });

  it('opens the full app at the same part: the address without ?embed', () => {
    expect(fullAppUrl('https://a.io/PortableParts.ppart.html?embed#1.abc')).toBe('https://a.io/PortableParts.ppart.html#1.abc');
    expect(fullAppUrl('https://a.io/PortableParts.ppart.html?perf&embed#1.abc')).toBe('https://a.io/PortableParts.ppart.html?perf#1.abc');
    expect(fullAppUrl('https://a.io/PortableParts.ppart.html?embed')).toBe('https://a.io/PortableParts.ppart.html');
  });

  it('copies an iframe as the spec gives it, with the title escaped', () => {
    expect(embedCode('https://a.io/v.html?embed#1.a&b', 'Part "12" <B>')).toBe(
      '<iframe src="https://a.io/v.html?embed#1.a&amp;b" title="Part &quot;12&quot; &lt;B&gt;" width="100%" height="480" style="border:0" allow="fullscreen" loading="lazy"></iframe>',
    );
  });
});

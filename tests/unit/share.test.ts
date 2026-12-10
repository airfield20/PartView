import { describe, expect, it } from 'vitest';
import { CHANNELS, TIERS, fitChannels, linkLength, preselect, shortfallBytes } from '../../src/share/tiers';
import { linkHtml, markdownLink } from '../../src/share/clipboard';

describe('share tiers (spec: Size budgets, Share panel)', () => {
  it('has the spec limits, smallest first', () => {
    expect(TIERS.map((t) => [t.id, t.maxChars])).toEqual([['qr', 1500], ['anywhere', 2000], ['email', 8000], ['browser', 64000]]);
    expect(CHANNELS.map((c) => c.id)).toEqual(['qr', 'text', 'email', 'chat', 'web', 'html']);
  });

  it('marks each channel fits or not, and preselects the smallest tier that fits', () => {
    const at = (n: number) => Object.fromEntries(fitChannels(n).map((f) => [f.channel.id, f.fits]));
    expect(at(1500)).toMatchObject({ qr: true, text: true, email: true, web: true });
    expect(at(1501)).toMatchObject({ qr: false, text: true });
    expect(at(8001)).toMatchObject({ qr: false, text: false, email: false, chat: false, web: true });
    expect(preselect(fitChannels(1200))).toBe('qr');
    expect(preselect(fitChannels(4200))).toBe('email');
    expect(preselect(fitChannels(30000))).toBe('web');
    expect(preselect(fitChannels(70000))).toBe('html');
    expect(fitChannels(9000).find((f) => f.channel.id === 'email')!.over).toBe(1000);
  });

  it('estimates link length and the bytes to lose', () => {
    // 3 bytes → 4 characters, plus the page address, "#" and "1."
    expect(linkLength('https://x.io/v', 3000)).toBe(14 + 3 + 4000);
    expect(shortfallBytes(1000)).toBe(750);
  });

  it('builds the rich link and Markdown safely', () => {
    expect(linkHtml('https://x.io/v#1.a&b', 'A <b> "c"')).toBe('<a href="https://x.io/v#1.a&amp;b">A &lt;b&gt; &quot;c&quot;</a>');
    expect(markdownLink('https://x.io/v#1.ab', 'Part [1]')).toBe('[Part \\[1\\]](https://x.io/v#1.ab)');
  });
});

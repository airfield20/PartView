import { describe, expect, it } from 'vitest';
import { AI_CHANNEL, CHANNELS, TIERS, fitChannel, fitChannels, linkLength, preselect, shortfallBytes } from '../../src/share/tiers';
import { linkHtml, markdownLink } from '../../src/share/clipboard';

describe('share tiers (spec: Size budgets, Share panel)', () => {
  it('has the spec limits, and the channels in the order the user chose', () => {
    expect(TIERS.map((t) => [t.id, t.maxChars])).toEqual([['qr', 1500], ['anywhere', 2000], ['email', 8000], ['browser', 64000]]);
    expect(CHANNELS.map((c) => c.id)).toEqual(['chat', 'html', 'email', 'web']);
    expect(AI_CHANNEL.copies).toBe('markdown');
  });

  it('marks each channel fits or not; recommends Teams or Slack, else the HTML file', () => {
    const at = (n: number) => Object.fromEntries(fitChannels(n).map((f) => [f.channel.id, f.fits]));
    expect(at(8000)).toEqual({ chat: true, html: true, email: true, web: true });
    expect(at(8001)).toEqual({ chat: false, html: true, email: false, web: true });
    expect(at(10_000_000).html).toBe(true); // any size
    expect(preselect(fitChannels(4200))).toBe('chat');
    expect(preselect(fitChannels(9000))).toBe('html');
    expect(fitChannels(9000).find((f) => f.channel.id === 'email')!.over).toBe(1000);
    expect(fitChannel(AI_CHANNEL, 64001).fits).toBe(false);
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

import { exportFileName } from '../../src/share/htmlExport';
describe('exported file names', () => {
  it('always end in .ppart.html', () => {
    expect(exportFileName('Flange — 2 callouts')).toBe('Flange 2 callouts.ppart.html');
    expect(exportFileName('bracket.html')).toBe('bracket.ppart.html');
    expect(exportFileName('bracket.ppart.html')).toBe('bracket.ppart.html');
    // Files named before the rename to Portable Parts (2026-12-14) lose their old ending.
    expect(exportFileName('bracket.PartView.html')).toBe('bracket.ppart.html');
    expect(exportFileName('')).toBe('part.ppart.html');
  });
});

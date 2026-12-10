/**
 * share: delivery channels and size tiers (plan: share module, created in M5; HTML export joins in M7).
 * Tier limits live in this one table, so they can be tuned after benchmarks (spec: Size budgets).
 */

export type TierId = 'qr' | 'anywhere' | 'email' | 'browser';

export interface Tier {
  id: TierId;
  label: string;
  /** Longest whole link, characters. */
  maxChars: number;
  safeFor: string;
}

/** Spec: Size budgets; M0 kept these limits (Browser only stays 64,000 until the iPhone test). */
export const TIERS: Tier[] = [
  { id: 'qr', label: 'QR', maxChars: 1500, safeFor: 'Scanning from a screen or printed traveler' },
  { id: 'anywhere', label: 'Anywhere', maxChars: 2000, safeFor: 'SMS, older Outlook, bookmarks, browser history' },
  { id: 'email', label: 'Email and chat', maxChars: 8000, safeFor: 'Current Outlook, Gmail, Slack, Teams' },
  { id: 'browser', label: 'Browser only', maxChars: 64000, safeFor: 'Links on web pages, rich-link paste' },
];

export type ChannelId = 'qr' | 'text' | 'email' | 'chat' | 'web' | 'html';

export interface Channel {
  id: ChannelId;
  label: string;
  /** The tier the link must fit, or null for any size (HTML file). */
  tier: TierId | null;
  output: string;
  /** Not built yet: the milestone that brings it. */
  comingIn?: string;
}

/** Spec: Share panel, in order of the tier they need (smallest first). */
export const CHANNELS: Channel[] = [
  { id: 'qr', label: 'QR code', tier: 'qr', output: 'QR image to show or print' },
  { id: 'text', label: 'Text message', tier: 'anywhere', output: 'Plain link' },
  { id: 'email', label: 'Email', tier: 'email', output: 'Rich hyperlink' },
  { id: 'chat', label: 'Teams or Slack', tier: 'email', output: 'Rich hyperlink' },
  { id: 'web', label: 'Web page, blog or AI chat', tier: 'browser', output: 'Markdown link' },
  { id: 'html', label: 'HTML file', tier: null, output: 'Complete app with the package inside', comingIn: 'M7' },
];

export const tierById = (id: TierId): Tier => TIERS.find((t) => t.id === id)!;

export interface ChannelFit {
  channel: Channel;
  fits: boolean;
  /** Characters over the limit (0 if it fits). */
  over: number;
  limit: number | null;
}

export function fitChannels(linkChars: number): ChannelFit[] {
  return CHANNELS.map((channel) => {
    if (!channel.tier) return { channel, fits: !channel.comingIn, over: 0, limit: null };
    const limit = tierById(channel.tier).maxChars;
    return { channel, fits: linkChars <= limit, over: Math.max(0, linkChars - limit), limit };
  });
}

/** The smallest-tier channel that fits (spec: preselected), else the HTML file. */
export function preselect(fits: ChannelFit[]): ChannelId {
  return fits.find((f) => f.fits && f.channel.tier)?.channel.id ?? 'html';
}

/** Base64url makes 4 characters per 3 bytes; the link adds the page address and "#1.". */
export function linkLength(base: string, packageBytes: number): number {
  return base.length + 1 + 2 + Math.ceil((packageBytes * 4) / 3);
}

/** How a channel that doesn't fit could: bytes of compressed package to lose. */
export function shortfallBytes(over: number): number {
  return Math.ceil((over * 3) / 4);
}

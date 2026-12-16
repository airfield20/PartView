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

export type ChannelId = 'chat' | 'html' | 'small' | 'email' | 'web' | 'ai';

export interface Channel {
  id: ChannelId;
  label: string;
  /** The tier the link must fit, or null for any size (HTML file). */
  tier: TierId | null;
  /** What gets copied: a titled link, embed code (an iframe, M12), or a Markdown link. */
  copies: 'rich' | 'snippet' | 'markdown' | 'file';
  output: string;
  /** Not built yet: the milestone that brings it. */
  comingIn?: string;
}

/**
 * The share grid, in the order the user asked for (QA, 2026-12-10): Teams or Slack first, then the
 * HTML file when the link is too long, then email, then the rest. QR code and text message were
 * dropped from the panel at the user's request (spec deviation); their tiers stay in the table.
 * "Share with an AI assistant" is its own button, apart from the grid.
 */
export const CHANNELS: Channel[] = [
  { id: 'chat', label: 'Teams or Slack', tier: 'email', copies: 'rich', output: 'Titled link' },
  { id: 'html', label: 'HTML file', tier: null, copies: 'file', output: 'Any size, works offline' },
  // The web file, .web.ppart.html (owner, 2026-12-15): the viewer without its big pieces, which it downloads
  // from portable.parts. Small enough for chat windows; the HTML file above stays the one to keep.
  { id: 'small', label: 'Web HTML file', tier: null, copies: 'file', output: 'Needs internet; small, for chat windows' },
  { id: 'email', label: 'Email', tier: 'email', copies: 'rich', output: 'Titled link' },
  { id: 'web', label: 'Embed in a web page', tier: 'browser', copies: 'snippet', output: 'Embed code: the viewer in the page' },
];

export const AI_CHANNEL: Channel = { id: 'ai', label: 'Share with an AI assistant', tier: 'browser', copies: 'markdown', output: 'Markdown link' };

export const tierById = (id: TierId): Tier => TIERS.find((t) => t.id === id)!;

export interface ChannelFit {
  channel: Channel;
  fits: boolean;
  /** Characters over the limit (0 if it fits). */
  over: number;
  limit: number | null;
}

export function fitChannel(channel: Channel, linkChars: number): ChannelFit {
  if (!channel.tier) return { channel, fits: !channel.comingIn, over: 0, limit: null };
  const limit = tierById(channel.tier).maxChars;
  return { channel, fits: linkChars <= limit, over: Math.max(0, linkChars - limit), limit };
}

export function fitChannels(linkChars: number): ChannelFit[] {
  return CHANNELS.map((channel) => {
    if (!channel.tier) return { channel, fits: !channel.comingIn, over: 0, limit: null };
    const limit = tierById(channel.tier).maxChars;
    return { channel, fits: linkChars <= limit, over: Math.max(0, linkChars - limit), limit };
  });
}

/** The recommended way: Teams or Slack when the link fits, else the HTML file (QA, 2026-12-10). */
export function preselect(fits: ChannelFit[]): ChannelId {
  return fits.find((f) => f.channel.id === 'chat')?.fits ? 'chat' : 'html';
}

/** Base64url makes 4 characters per 3 bytes; the link adds the page address and "#1.". */
export function linkLength(base: string, packageBytes: number): number {
  return base.length + 1 + 2 + Math.ceil((packageBytes * 4) / 3);
}

/** How a channel that doesn't fit could: bytes of compressed package to lose. */
export function shortfallBytes(over: number): number {
  return Math.ceil((over * 3) / 4);
}

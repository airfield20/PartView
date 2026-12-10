/**
 * Copy link (spec: Link mode): text/html (a titled hyperlink) and text/plain (the bare URL) at
 * once, so pasting into email, Teams, Slack or Docs shows the title, not the raw URL.
 * Falls back to plain text, then to a hidden text area, where the async Clipboard API is missing.
 */
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function linkHtml(url: string, title: string): string {
  return `<a href="${escapeHtml(url)}">${escapeHtml(title)}</a>`;
}

export function markdownLink(url: string, title: string): string {
  return `[${title.replace(/([\\[\]])/g, '\\$1')}](${url.replace(/\)/g, '%29')})`;
}

function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/** 'rich': hyperlink and URL; 'plain': URL only; 'failed': copy it by hand. */
export async function copyLink(url: string, title: string): Promise<'rich' | 'plain' | 'failed'> {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([linkHtml(url, title)], { type: 'text/html' }),
          'text/plain': new Blob([url], { type: 'text/plain' }),
        }),
      ]);
      return 'rich';
    }
  } catch {
    /* fall through to plain text */
  }
  return (await copyText(url)) ? 'plain' : 'failed';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return legacyCopy(text);
  }
}

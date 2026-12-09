/**
 * Pure helpers for the M1 file-inspection worker. Kept free of worker globals
 * so they run in unit tests under Node.
 */

export type DetectedKind = 'step' | 'pdf' | 'dxf' | 'png' | 'jpeg' | 'gif' | 'webp' | 'svg' | 'unknown';

/** Recognise a file from its first bytes (with the name as a tiebreaker for text formats). */
export function sniff(head: Uint8Array, name = ''): DetectedKind {
  const b = head;
  const startsWith = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (startsWith(0xff, 0xd8, 0xff)) return 'jpeg';
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'gif';
  if (startsWith(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  if (startsWith(0x25, 0x50, 0x44, 0x46)) return 'pdf'; // %PDF

  const text = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 512)).replace(/^﻿/, '').trimStart();
  if (text.startsWith('ISO-10303-21')) return 'step';
  // `!-{2}` instead of a literal comment opener, so the bundle can be inlined into an HTML <script>.
  if (/^(<\?xml[^>]*>\s*)?(<!-{2}[\s\S]*?-{2}>\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text)) return 'svg';
  const lower = name.toLowerCase();
  if (lower.endsWith('.dxf') && /^0\s*\r?\n\s*SECTION/.test(text)) return 'dxf';
  return 'unknown';
}

/** Incremental 32-bit FNV-1a. A cheap content fingerprint for M1; M13 adds SHA-256 for hash checks. */
export function fnv1a(bytes: Uint8Array, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function hex32(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

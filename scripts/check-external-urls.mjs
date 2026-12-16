#!/usr/bin/env node
/**
 * Build check (spec: Self-hosted dependencies): fails if any built file references an
 * external URL except for explicitly allowed references.
 *
 * Usage: node scripts/check-external-urls.mjs <dir> [<dir> ...]
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ALLOWED = [
  /^https?:\/\/www\.w3\.org\/(1998\/Math\/MathML|1999\/xhtml|1999\/xlink|2000\/svg|XML\/1998\/namespace|2000\/xmlns\/?|1999\/XSL\/Transform|2000\/09\/xmldsig#)$/,
  // pdf.js (M9): XML namespaces of XFA forms and XMP metadata, compared as strings, never fetched.
  /^http:\/\/www\.xfa\.org\/schema\/[a-z0-9/.-]*$/,
  /^http:\/\/ns\.adobe\.com\/(xmpmeta|xfdf|xdp|xdp\/pdf)\/$/,
  // pdf.js: dummy bases for new URL() when checking whether a link is well formed, never fetched.
  /^https:\/\/foo\.bar$/,
  /^http:\/\/example\.com$/,
  // Files panel: placeholder text of the Add by URL field (the owner's GitHub Pages flange), never fetched.
  /^https:\/\/portable\.parts\/test-parts\/flange_mm_AP242\.step$/,
  // First-party Cloud API and sign-in. The viewer only connects from Portable Parts sites.
  /^https:\/\/cloud\.portable\.parts$/,
  // The web viewer's pages on portable.parts (owner, 2026-12-15): fetched only when the user saves a
  // .web.ppart.html (src/share/webExport.ts), or an offline copy from inside one. The offline viewer never
  // fetches them by itself.
  /^https:\/\/portable\.parts\/web\/(viewer|offline-viewer)$/,
  // <link rel="alternate"> to the notes for AI assistants: metadata, never fetched by browsers.
  /^https:\/\/portable\.parts\/llms\.txt$/,
  // The licence comment at the top of the app's HTML (Apache-2.0 notice), never fetched.
  /^https:\/\/github\.com\/airfield20\/PortableParts$/,
];
const TEXT_EXT = /\.(html?|m?js|css|json|svg|txt|map|webmanifest|xml)$/i;
// Absolute http(s) URLs and protocol-relative URLs with a host ("//cdn.example.com/...").
const URL_RE = /\b(?:https?:)?\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s"'`)<>\\]*)?/gi;

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  console.error('usage: check-external-urls.mjs <dir> [<dir> ...]');
  process.exit(2);
}

function* walk(d) {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const problems = [];
let scanned = 0;
for (const d of dirs) {
  if (!existsSync(d)) {
    console.error(`check-external-urls: ${d} does not exist (build first)`);
    process.exit(2);
  }
  for (const file of walk(d)) {
    if (!TEXT_EXT.test(file)) continue;
    scanned++;
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(URL_RE)) {
      const url = m[0].replace(/[.,;]+$/, '');
      // Protocol-relative matches inside regex sources / comments like "a//b.c" need a host-like start.
      if (url.startsWith('//') && !/^\/\/[a-z0-9-]+\.[a-z]/i.test(url)) continue;
      if (ALLOWED.some((re) => re.test(url))) continue;
      const line = text.slice(0, m.index).split('\n').length;
      const ctx = text.slice(Math.max(0, m.index - 40), m.index + url.length + 20).replace(/\s+/g, ' ');
      problems.push(`${relative(process.cwd(), file)}:${line}  ${url}\n      …${ctx}…`);
    }
  }
}

if (problems.length) {
  console.error(`check-external-urls: ${problems.length} external URL reference(s) found:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-external-urls: OK, ${scanned} files scanned in ${dirs.join(', ')}, no external URLs`);

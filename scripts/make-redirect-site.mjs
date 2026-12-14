/**
 * The GitHub Pages site (redirect-site/): the site moved to https://portable.parts on 2026-12-14.
 * Every page here, and any other address (404.html), sends the visitor to the same page on
 * portable.parts, keeping the query and the fragment, so links with a part in them (#1.…) still open.
 * The repo's Pages address is https://airfield20.github.io/PortableParts/.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET = 'https://portable.parts';
const PREFIX = '/PortableParts';
const out = join(fileURLToPath(new URL('..', import.meta.url)), 'redirect-site');

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Portable Parts has moved to portable.parts</title>
<meta name="robots" content="noindex">
<script>
  var path = location.pathname.indexOf('${PREFIX}') === 0 ? location.pathname.slice(${PREFIX.length}) : location.pathname;
  location.replace('${TARGET}' + (path || '/') + location.search + location.hash);
</script>
</head>
<body>
<p>Portable Parts has moved to <a href="${TARGET}/">portable.parts</a>.</p>
</body>
</html>
`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const name of ['index.html', '404.html', 'PortableParts.ppart.html', 'PartView.PartView.html', 'open-source.html']) {
  writeFileSync(join(out, name), page);
}
writeFileSync(join(out, '.nojekyll'), '');
console.log(`make-redirect-site: wrote redirect-site/ (pages forward to ${TARGET})`);

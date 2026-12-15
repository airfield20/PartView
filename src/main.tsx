import { render } from 'preact';
import './ui/styles.css';
import { App } from './ui/components';
import { store } from './store/store';
import { ImporterRegistry } from './importers/registry';
import { createFileImporter } from './importers/fileImporter';
import { createStepImporter } from './importers/stepImporter';
import { createPrintImporters } from './prints/printImporter';
import lexendUrl from '@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2?url';
import { boot, openPackage } from './boot/boot';
import { onCloudSite } from './cloud/config';
import { fetchPackage } from './cloud/api';
import { fragmentFor } from './codec/codec';
import { isEmbedUrl } from './share/embed';
import { perfMonitorEnabled, startPerfMonitor } from './perf/longTasks';

const params = new URLSearchParams(location.search);

// Lexend (OFL-1.1): designed to make reading easier, including for people with dyslexia, and
// professional to look at. Bundled (single file: a data URI), so nothing is fetched from elsewhere.
try {
  const lexend = new FontFace('Lexend', `url(${lexendUrl}) format('woff2')`, { weight: '100 900', display: 'swap' });
  document.fonts.add(lexend);
  void lexend.load().catch(() => undefined);
} catch {
  /* the system font stays */
}
const root = document.getElementById('app')!;

// Importers: STEP (M2), then a catch-all that lists any other file with its size.
// `?slow` slows the catch-all down so the loading animation can be checked by hand on small files.
const importers = new ImporterRegistry();
importers.register(createStepImporter());
for (const imp of createPrintImporters()) importers.register(imp);
importers.register(createFileImporter({ slowMsPerChunk: params.has('slow') ? 150 : undefined }));

// M12: the embed view only shows a part (View mode, no author tools), even before a package opens.
if (isEmbedUrl(location.search)) store.dispatch({ type: 'mode/set', mode: 'view' });
render(<App importers={importers} perf={null} />, root);

// Portable Parts Cloud: /p/<id> on the cloud site opens that part's package (bytes from the API).
// Older Share links used /p/<id>#1.… . Their fragment holds the edited copy.
const cloudPart = onCloudSite() && !/^#\d+\./.test(location.hash) ? /^\/p\/([0-9A-Za-z]{22})\/?$/.exec(location.pathname)?.[1] : undefined;

async function openCloudPart(id: string): Promise<void> {
  try {
    const bytes = await fetchPackage(id);
    await openPackage(fragmentFor(bytes), { store, importers });
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    store.dispatch({ type: 'notice/shown', notice: { id: 'cloud-part', level: 'error', text: `${text} If it's yours, sign in at ${location.origin}/login and open it again.` } });
  }
}

requestAnimationFrame(() => {
  void (cloudPart ? openCloudPart(cloudPart) : boot({ store, importers }));
});
// A shared link pasted into this tab changes only the fragment: open it without a reload.
window.addEventListener('hashchange', () => void boot({ store, importers }));

// The long-task monitor starts once the first 3D frame is on screen, so one-time startup work
// (script evaluation, first shader compile) isn't counted; startup has its own load-time target.
let started = false;
const startMonitor = () => {
  if (started) return;
  started = true;
  setTimeout(() => {
    if (perfMonitorEnabled()) render(<App importers={importers} perf={startPerfMonitor()} />, root);
    document.documentElement.dataset.ready = 'true';
  }, 0);
};
root.addEventListener('viewer:firstframe', startMonitor, { once: true });
// No WebGL2: there is no first frame, but the rest of the app still works.
setTimeout(startMonitor, 3000);

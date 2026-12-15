import { render } from 'preact';
import { cloudTabTitle, openCloudPart as openCloudPartInfo, setOpenCloudPart } from './cloud/current';
import './ui/styles.css';
import { App } from './ui/components';
import { store } from './store/store';
import { ImporterRegistry } from './importers/registry';
import { createFileImporter } from './importers/fileImporter';
import { createStepImporter } from './importers/stepImporter';
import { createPrintImporters } from './prints/printImporter';
import lexendUrl from '@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2?url';
import { boot, openPackage } from './boot/boot';
import { cloudDraft, onCloudSite } from './cloud/config';
import { cloudBranding, CloudError, fetchPackage, partInfo } from './cloud/api';
import { fragmentFor } from './codec/codec';
import { isEmbedUrl } from './share/embed';
import { isHosted, listenForHost } from './boot/host';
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

// Portable Parts Cloud: /p/<id> on the cloud site opens that part's package (bytes from the API).
// Older Share links used /p/<id>#1.… . Their fragment holds the edited copy.
const cloudPart = onCloudSite() && !/^#\d+\./.test(location.hash) ? /^\/p\/([0-9A-Za-z]{22})\/?$/.exec(location.pathname)?.[1] : undefined;
const embed = isEmbedUrl(location.search);
if (cloudPart || embed) store.dispatch({ type: 'mode/set', mode: 'view' });
render(<App importers={importers} perf={null} />, root);

async function openCloudPart(id: string): Promise<void> {
  try {
    const [bytes, part] = await Promise.all([
      fetchPackage(id),
      partInfo(id).catch(() => undefined),
    ]);
    if (part) setOpenCloudPart({ id, title: part.title, folderTitle: part.folderTitle, mine: part.mine });
    await openPackage(fragmentFor(bytes), { store, importers }, {
      mode: part?.mine && params.has('author') && !embed ? 'author' : 'view',
      title: part?.title,
    });
    const open = openCloudPartInfo();
    if (open) open.ownBrand = store.getState().manifest.brand;
    // The project's branding wins over the part's own (owner, 2026-12-15).
    if (part?.brand != null) {
      store.dispatch({ type: 'brand/set', brand: Object.keys(part.brand).length ? part.brand : undefined });
      if (open) open.projectBrand = store.getState().manifest.brand;
    }
    document.title = cloudTabTitle() ?? document.title;
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    store.dispatch({ type: 'notice/shown', notice: { id: 'cloud-part', level: 'error', text: `${text} If it's yours, sign in at ${location.origin}/login and open it again.` } });
  }
}

async function loadDraftBranding(): Promise<void> {
  const draft = cloudDraft();
  if (!draft || location.hash || document.getElementById('pkg')) return;
  try {
    const result = await cloudBranding(draft.folderId).catch((err: unknown) => {
      if (!draft.folderId || !(err instanceof CloudError) || err.status !== 404) throw err;
      const url = new URL(location.href);
      url.searchParams.delete('folder');
      history.replaceState(null, '', url);
      return cloudBranding(null);
    });
    const current = store.getState();
    if (result.brand && !location.hash && !current.manifest.brand && current.mode === 'author') {
      store.dispatch({ type: 'brand/set', brand: result.brand });
    }
  } catch {
    // Creating a part can continue with Portable Parts branding if the account is unavailable.
  }
}

// Inside a small file: listen now, not in an animation frame (a covered or off-screen frame gets
// none until it's shown, and the small file is waiting for this viewer before it shows it).
const hosted = isHosted(location.search);
if (hosted) listenForHost({ store, importers });
requestAnimationFrame(() => {
  if (!hosted) void (cloudPart ? openCloudPart(cloudPart) : boot({ store, importers }));
  if (!cloudPart && !embed && !hosted) void loadDraftBranding();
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

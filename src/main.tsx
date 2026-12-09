import { render } from 'preact';
import './ui/styles.css';
import { App } from './ui/components';
import { store } from './store/store';
import { ImporterRegistry } from './importers/registry';
import { createFileImporter } from './importers/fileImporter';
import { boot } from './boot/boot';
import { perfMonitorEnabled, startPerfMonitor } from './perf/longTasks';

const params = new URLSearchParams(location.search);
const root = document.getElementById('app')!;

// Importers: M1 has only the catch-all stub. `?slow` slows it down so the loading animation can be checked by hand.
const importers = new ImporterRegistry();
importers.register(createFileImporter({ slowMsPerChunk: params.has('slow') ? 150 : undefined }));

render(<App importers={importers} perf={null} />, root);

requestAnimationFrame(() => {
  void boot({ store, importers });
});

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

(async () => {
  const r = {};
  try { await WebAssembly.instantiate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); r.wasm = true; } catch (e) { r.wasm = String(e); }
  try {
    const w = new Worker(URL.createObjectURL(new Blob(['postMessage(42)'], { type: 'text/javascript' })));
    r.blobWorker = await new Promise((res) => { w.onmessage = (e) => res(e.data === 42); w.onerror = () => res('error event'); setTimeout(() => res('timeout'), 4000); });
  } catch (e) { r.blobWorker = String(e); }
  r.webCryptoSubtle = !!(self.crypto && crypto.subtle);
  r.isSecureContext = self.isSecureContext;
  try { new DecompressionStream('gzip'); r.decompressionStream = true; } catch (e) { r.decompressionStream = String(e); }
  try { r.webgl2 = !!document.createElement('canvas').getContext('webgl2'); } catch (e) { r.webgl2 = String(e); }
  r.origin = String(self.origin);
  parent.postMessage({ m0: 'datauri', r, size: document.documentElement.outerHTML.length }, '*');
})();

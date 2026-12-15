import { render } from 'preact';
import { createStepImporter } from '../importers/stepImporter';
import type { StepModel } from '../importers/stepModel';
import { DxfArtwork } from '../prints/DxfArtwork';
import { parseDxf } from '../prints/dxf';
import { sheetFrame } from '../prints/dxfSheet';
import { closePdf, openPdf } from '../prints/pdf';
import { Viewer } from '../viewer/viewer';
import { MAX_THUMBNAIL_BYTES, MAX_THUMBNAIL_EDGE } from './thumbnailLimits';

export interface ThumbnailSource {
  name: string;
  type: string;
  data: Blob | ArrayBuffer;
}

const EDGE = Math.min(384, MAX_THUMBNAIL_EDGE);

/** Model thumbnails: white background with a blue grid, like the Portable Parts pages (owner, 2026-12-15),
 *  whatever theme the uploader's viewer uses. */
const THUMBNAIL_PALETTE = { bg: '#ffffff', model: '#a7b6c7', edge: '#1d2530', wire: '#3b4a5c', grid1: '#9db3ff', grid2: '#dfe7ff' };

function sizedCanvas(width: number, height: number, edge = EDGE) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, edge / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is unavailable.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function modelCanvas(model: StepModel): HTMLCanvasElement {
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: EDGE + 'px', height: EDGE + 'px' });
  document.body.appendChild(host);
  let viewer: Viewer | undefined;
  // The palette is shared by every viewer on the page. This all runs in one task, so the open part
  // never paints in the thumbnail's colours before the palette is restored.
  const saved = Viewer.currentPalette();
  Viewer.setPalette(THUMBNAIL_PALETTE);
  try {
    viewer = new Viewer(host);
    viewer.renderer.setPixelRatio(1);
    viewer.setProjection('ortho');
    viewer.showModel(model);
    viewer.fitTight([1, -1, 0.8], model.positions, 1.15);
    const source = viewer.renderNow();
    const { canvas, context } = sizedCanvas(source.width, source.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    viewer?.dispose();
    viewer?.renderer.forceContextLoss();
    host.remove();
    Viewer.setPalette(saved);
  }
}

async function pdfCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const id = 'thumbnail-' + crypto.randomUUID();
  try {
    const doc = await openPdf(id, () => blob.arrayBuffer());
    const page = await doc.getPage(1);
    const full = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: EDGE / Math.max(full.width, full.height) });
    const { canvas, context } = sizedCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    return canvas;
  } finally {
    closePdf(id);
  }
}

async function imageCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const image = await createImageBitmap(blob);
  try {
    const { canvas, context } = sizedCanvas(image.width, image.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    image.close();
  }
}

async function dxfCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const drawing = parseDxf(await blob.text());
  const sheet = sheetFrame(drawing);
  const { canvas, context } = sizedCanvas(sheet.w, sheet.h);
  const mount = document.createElement('div');
  render(<DxfArtwork drawing={drawing} width={canvas.width} height={canvas.height} />, mount);
  const svg = new XMLSerializer().serializeToString(mount.firstElementChild!);
  render(null, mount);
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  context.drawImage(image, 0, 0);
  return canvas;
}

async function encodeThumbnail(source: HTMLCanvasElement): Promise<Blob | null> {
  const encode = (canvas: HTMLCanvasElement, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  const preview = await encode(source, 0.78);
  if (!preview || preview.size <= MAX_THUMBNAIL_BYTES) return preview;
  const { canvas, context } = sizedCanvas(source.width, source.height, 256);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const smaller = await encode(canvas, 0.65);
  return smaller && smaller.size <= MAX_THUMBNAIL_BYTES ? smaller : null;
}

/** Prefer the model, then a print. A failed preview does not prevent a part upload. */
export async function partThumbnail(files: ThumbnailSource[], loadedModel?: StepModel): Promise<Blob | null> {
  if (loadedModel) {
    try {
      const preview = await encodeThumbnail(modelCanvas(loadedModel));
      if (preview) return preview;
    } catch {
      // A browser without WebGL can still make a print thumbnail.
    }
  }
  const renderers = { image: imageCanvas, pdf: pdfCanvas, dxf: dxfCanvas };
  const ordered = [...files].sort((a, b) => Number(b.type === 'step') - Number(a.type === 'step'));
  for (const file of ordered) {
    const { name, type, data } = file;
    if (type === 'step' && loadedModel) continue;
    if (type !== 'step' && type !== 'image' && type !== 'pdf' && type !== 'dxf') continue;
    const blob = data instanceof Blob ? data : new Blob([data], { type: /\.svg$/i.test(name) ? 'image/svg+xml' : '' });
    try {
      let canvas: HTMLCanvasElement | undefined;
      if (type === 'step') {
        const result = await createStepImporter().load(blob, name, { onProgress: () => {}, signal: new AbortController().signal });
        if (result.model) canvas = modelCanvas(result.model as StepModel);
      } else {
        canvas = await renderers[type](blob);
      }
      const preview = canvas && await encodeThumbnail(canvas);
      if (preview) return preview;
    } catch {
      // Try the next embedded file when a preview is unavailable.
    }
  }
  return null;
}

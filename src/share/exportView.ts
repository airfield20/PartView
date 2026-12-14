/**
 * Pictures of what's on screen (M13: export any view, 2D or 3D): a drawing sheet or the 3D view as
 * a PNG or a one-page PDF. The views are WebGL canvases with HTML labels and SVG leaders on top,
 * so the picture is drawn here from all three, in page order, at a higher resolution.
 */
import { viewerOfCanvas } from '../viewer/viewer';

/** Draw an element and everything in it onto a canvas, `scale` canvas pixels per CSS pixel. */
export function rasterize(root: HTMLElement, scale = 2, background = '#ffffff'): HTMLCanvasElement {
  const r0 = root.getBoundingClientRect();
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(r0.width * scale));
  out.height = Math.max(1, Math.round(r0.height * scale));
  const g = out.getContext('2d')!;
  const reset = () => g.setTransform(scale, 0, 0, scale, -r0.left * scale, -r0.top * scale);
  reset();
  g.fillStyle = background;
  g.fillRect(r0.left, r0.top, r0.width, r0.height);
  const skip = (el: Element) => !!el.closest('button, [data-export-skip], .b-actions, .b-act');
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el !== root && skip(el)) continue;
    if (!shown(el)) continue;
    if (el instanceof HTMLCanvasElement) {
      const v = viewerOfCanvas.get(el);
      const src = v ? v.renderNow() : el;
      const r = el.getBoundingClientRect();
      g.drawImage(src, r.left, r.top, r.width, r.height);
      continue;
    }
    if (el instanceof SVGElement) {
      if (!(el instanceof SVGSVGElement)) drawSvgShape(g, el as SVGGraphicsElement, scale, r0);
      reset();
      continue;
    }
    if (!(el instanceof HTMLElement)) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, r.width / 2, r.height / 2);
    if (visibleColour(cs.backgroundColor) && el !== root) {
      g.fillStyle = cs.backgroundColor;
      g.beginPath();
      g.roundRect(r.left, r.top, r.width, r.height, radius);
      g.fill();
    }
    const bw = parseFloat(cs.borderTopWidth) || 0;
    if (bw > 0 && cs.borderTopStyle !== 'none' && visibleColour(cs.borderTopColor)) {
      g.strokeStyle = cs.borderTopColor;
      g.lineWidth = bw;
      g.beginPath();
      g.roundRect(r.left + bw / 2, r.top + bw / 2, r.width - bw, r.height - bw, Math.max(0, radius - bw / 2));
      g.stroke();
    }
    drawText(g, el, cs);
  }
  return out;
}

function shown(el: Element): boolean {
  if ((el as HTMLElement).hidden) return false;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    if ((e as HTMLElement).hidden) return false;
  }
  return true;
}

function visibleColour(c: string): boolean {
  if (!c || c === 'transparent') return false;
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (!m) return true;
  const parts = m[1].split(/[ ,/]+/).filter(Boolean);
  return parts.length < 4 || parseFloat(parts[3]) > 0;
}

/** The element's own text (not its children's), line by line where it wrapped. */
function drawText(g: CanvasRenderingContext2D, el: HTMLElement, cs: CSSStyleDeclaration): void {
  for (const node of el.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0);
    if (!rects.length) continue;
    g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    g.fillStyle = cs.color;
    g.textBaseline = 'middle';
    if (rects.length === 1) {
      g.fillText(text, rects[0].left, rects[0].top + rects[0].height / 2);
      continue;
    }
    // Wrapped: fill each line's box with as many words as fit it.
    const words = text.split(' ');
    for (const r of rects) {
      let line = '';
      while (words.length && g.measureText(line ? `${line} ${words[0]}` : words[0]).width <= r.width + 1) line = line ? `${line} ${words.shift()}` : words.shift()!;
      if (!line && words.length) line = words.shift()!;
      g.fillText(line, r.left, r.top + r.height / 2);
    }
  }
}

/** One SVG shape (leader lines, marks), in its own coordinates mapped to the page. */
function drawSvgShape(g: CanvasRenderingContext2D, el: SVGGraphicsElement, scale: number, r0: DOMRect): void {
  const m = el.getScreenCTM?.();
  if (!m) return;
  const cs = getComputedStyle(el);
  g.setTransform(m.a * scale, m.b * scale, m.c * scale, m.d * scale, (m.e - r0.left) * scale, (m.f - r0.top) * scale);
  const tag = el.tagName.toLowerCase();
  const n = (a: string) => parseFloat(el.getAttribute(a) ?? '0') || 0;
  let path: Path2D;
  if (tag === 'line') {
    path = new Path2D();
    path.moveTo(n('x1'), n('y1'));
    path.lineTo(n('x2'), n('y2'));
  } else if (tag === 'path') path = new Path2D(el.getAttribute('d') ?? '');
  else if (tag === 'circle') {
    path = new Path2D();
    path.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2);
  } else if (tag === 'rect') {
    path = new Path2D();
    path.rect(n('x'), n('y'), n('width'), n('height'));
  } else if (tag === 'polyline' || tag === 'polygon') {
    const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
    path = new Path2D();
    for (let i = 0; i + 1 < pts.length; i += 2) (i ? path.lineTo : path.moveTo).call(path, pts[i], pts[i + 1]);
    if (tag === 'polygon') path.closePath();
  } else return;
  if (visibleColour(cs.fill) && cs.fill !== 'none') {
    g.fillStyle = cs.fill;
    g.fill(path);
  }
  if (cs.stroke && cs.stroke !== 'none' && visibleColour(cs.stroke)) {
    g.strokeStyle = cs.stroke;
    g.lineWidth = parseFloat(cs.strokeWidth) || 1;
    g.stroke(path);
  }
}

export function canvasPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("couldn't make the picture"))), 'image/png'));
}

/**
 * A one-page PDF holding the picture, losslessly (RGB, Flate), sized so its longer side is 11 in
 * (Letter/Tabloid friendly) at the picture's own shape.
 */
export async function canvasPdf(c: HTMLCanvasElement, title: string): Promise<Blob> {
  const w = c.width;
  const h = c.height;
  const rgba = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i];
    rgb[j + 1] = rgba[i + 1];
    rgb[j + 2] = rgba[i + 2];
  }
  const img = await deflate(rgb);
  const long = 792;
  const pw = w >= h ? long : (long * w) / h;
  const ph = w >= h ? (long * h) / w : long;
  const content = `q ${pw.toFixed(2)} 0 0 ${ph.toFixed(2)} 0 0 cm /Im0 Do Q`;
  const enc = new TextEncoder();
  const safeTitle = title.replace(/[\\()]/g, (ch) => `\\${ch}`).replace(/[^\x20-\x7e]/g, '?');
  const objs: (string | [string, Uint8Array])[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    [`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${img.length} >>`, img],
    [`<< /Length ${content.length} >>`, enc.encode(content)],
    `<< /Title (${safeTitle}) /Producer (Portable Parts) >>`,
  ];
  const parts: Uint8Array[] = [enc.encode('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
  let at = parts[0].length;
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(at);
    const head = enc.encode(`${i + 1} 0 obj\n${typeof o === 'string' ? o : `${o[0]}\nstream\n`}`);
    const body = typeof o === 'string' ? new Uint8Array() : o[1];
    const tail = enc.encode(typeof o === 'string' ? '\nendobj\n' : '\nendstream\nendobj\n');
    parts.push(head, body, tail);
    at += head.length + body.length + tail.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  parts.push(enc.encode(`${xref}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

/** zlib (RFC 1950), which is what PDF's FlateDecode reads. */
async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate');
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(cs));
  return new Uint8Array(await out.arrayBuffer());
}

/** Save a blob as a download. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

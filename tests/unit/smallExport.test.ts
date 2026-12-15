import { describe, expect, it } from 'vitest';
import { buildSmallExport, smallHtml } from '../../src/share/smallExport';
import { exportFileName } from '../../src/share/htmlExport';

describe('small Portable Part file', () => {
  it('carries the package block and frames the viewer from portable.parts', () => {
    const html = smallHtml('1.AQEbAAAA', 'Flange <rev B>');
    expect(html).toContain('<script type="application/octet-stream" id="pkg">1.AQEbAAAA</script>');
    expect(html).toContain('src="https://portable.parts/PortableParts.ppart.html?host=1"');
    expect(html).toContain('<title>3D Model Machinist View - Flange &lt;rev B&gt;</title>');
    expect(html).not.toContain('<rev B>');
    expect(html).toContain('var ORIGIN = "https://portable.parts"');
  });
  it('names web files .web.ppart.html and offline files .ppart.html (owner)', () => {
    expect(buildSmallExport('1.AQEb', 'Flange').name).toBe('Flange.web.ppart.html');
    expect(exportFileName('Flange')).toBe('Flange.ppart.html');
    expect(exportFileName('Flange.web.ppart.html', true)).toBe('Flange.web.ppart.html');
    expect(exportFileName('Flange.web.ppart.html')).toBe('Flange.ppart.html');
  });
  it('refuses anything that isn’t package text', () => {
    expect(() => smallHtml('1.abc</script><script>alert(1)', 'x')).toThrow();
    expect(() => smallHtml('hello', 'x')).toThrow();
  });
});

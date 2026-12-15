import { describe, expect, it } from 'vitest';
import { smallHtml } from '../../src/share/smallExport';

describe('small Portable Part file', () => {
  it('carries the package block and frames the viewer from portable.parts', () => {
    const html = smallHtml('1.AQEbAAAA', 'Flange <rev B>');
    expect(html).toContain('<script type="application/octet-stream" id="pkg">1.AQEbAAAA</script>');
    expect(html).toContain('src="https://portable.parts/PortableParts.ppart.html?host=1"');
    expect(html).toContain('<title>3D Model Machinist View - Flange &lt;rev B&gt;</title>');
    expect(html).not.toContain('<rev B>');
    expect(html).toContain('var ORIGIN = "https://portable.parts"');
  });
  it('refuses anything that isn’t package text', () => {
    expect(() => smallHtml('1.abc</script><script>alert(1)', 'x')).toThrow();
    expect(() => smallHtml('hello', 'x')).toThrow();
  });
});

#!/usr/bin/env python3
"""
Make a Portable Part (https://portable.parts) from a STEP model and its prints.

Python 3.8+, standard library only, so it runs in AI assistants' code sandboxes. The format is
open: https://github.com/airfield20/PortableParts/blob/main/docs/ppf-spec.md

  python make-ppart.py model.step [print.pdf drawing.dxf photo.png ...] --title "Flange rev B"

Writes one file, next to the model unless --out says otherwise:
  <title>.ppart.html       (default) the offline file: the whole viewer inside, about 13 MB plus the
                           part. Opens later and anywhere, with no internet. Make this one unless the
                           user wants to see the part in a chat window.
  <title>.web.ppart.html   (--web) the web file: the viewer without its 3D engine and readers, which
                           it downloads from portable.parts when opened, so it needs internet. About
                           1 MB plus the part: only for showing the part in a chat window, whose
                           previews refuse files as big as the offline one.
Both are a viewer page from portable.parts with the part added; the script downloads the right page
(https://portable.parts/web/offline-viewer or https://portable.parts/web/viewer), or give a saved copy
with --viewer. It also prints a portable.parts link with the part inside, which opens it too.

Options: --units mm|in, --decimals N, --open-print (open on the first print, beside the model),
--notes "text" (the part's notepad).
"""
import argparse
import base64
import json
import os
import re
import sys
import urllib.request
import zlib

VIEWER = "https://portable.parts/PortableParts.ppart.html"
TYPES = {".step": "step", ".stp": "step", ".pdf": "pdf", ".dxf": "dxf",
         ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".gif": "image"}


def package_text(title, files, units="mm", decimals=3, open_print=False, notes=""):
    """files: list of (name, type, bytes). Returns the package text "1.<base64url>" (spec §2–§5)."""
    if sum(1 for _, t, _ in files if t == "step") != 1:
        raise ValueError("a Portable Part has exactly one STEP model")
    manifest = {
        "v": 1,
        "title": title,
        "units": {"display": units, "decimals": decimals},
        "files": [{"id": "f%d" % i, "name": n, "type": t, "bytes": len(b)} for i, (n, t, b) in enumerate(files)],
        "views": [],
        "callouts": [],
    }
    if notes:
        manifest["notepad"] = notes[:4000]
    prints = [f["id"] for f in manifest["files"] if f["type"] != "step"]
    if open_print and prints:
        manifest["defaultView"] = prints[0]
        manifest["defaultSplit"] = True
    manifest["replies"] = []
    m = json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    container = len(m).to_bytes(4, "little") + m + b"".join(len(b).to_bytes(4, "little") + b for _, _, b in files)
    z = zlib.compressobj(9, zlib.DEFLATED, -15)  # codec 0: raw deflate (RFC 1951)
    body = z.compress(container) + z.flush()
    return "1." + base64.urlsafe_b64encode(bytes([1, 0]) + body).decode("ascii").rstrip("=")


OFFLINE_VIEWER = "https://portable.parts/web/offline-viewer"
WEB_VIEWER = "https://portable.parts/web/viewer"


def with_package(viewer_html, pkg):
    """A viewer page with the package block just before its last </body> (spec §6)."""
    page = re.sub(r'<script type="application/json" id="sample-parts">.*?</script>\s*', "", viewer_html, flags=re.S)
    # Only a real package block: the viewer's own code also contains this tag.
    page = re.sub(r'<script type="application/octet-stream" id="pkg">\d+\.[A-Za-z0-9_-]*</script>\s*', "", page)
    at = page.rfind("</body>")
    if at < 0:
        raise ValueError("that isn't a Portable Parts viewer page")
    return page[:at] + '<script type="application/octet-stream" id="pkg">%s</script>\n' % pkg + page[at:]


def main(argv=None):
    ap = argparse.ArgumentParser(description="Make a Portable Part from a STEP model and its prints.")
    ap.add_argument("files", nargs="+", help="one .step/.stp, plus any .pdf, .dxf and images")
    ap.add_argument("--title", help="the part's title (default: the STEP file's name)")
    ap.add_argument("--units", choices=["mm", "in"], default="mm")
    ap.add_argument("--decimals", type=int, default=3)
    ap.add_argument("--open-print", action="store_true", help="open on the first print, beside the model")
    ap.add_argument("--notes", default="", help="the part's notepad text")
    ap.add_argument("--web", action="store_true", help="make the web file (about 1 MB plus the part, needs internet) for viewing in a chat window")
    ap.add_argument("--viewer", metavar="VIEWER_HTML", help="a saved copy of the viewer page (default: download it from portable.parts)")
    ap.add_argument("--out", help="folder for the result (default: the STEP file's folder)")
    a = ap.parse_args(argv)
    files = []
    for path in a.files:
        kind = TYPES.get(os.path.splitext(path)[1].lower())
        if not kind:
            sys.exit("Unsupported file: %s (use STEP, PDF, DXF, PNG, JPEG, WebP or GIF)" % path)
        with open(path, "rb") as f:
            files.append((os.path.basename(path), kind, f.read()))
    step = next((n for n, t, _ in files if t == "step"), None)
    if not step:
        sys.exit("Give one STEP model (.step or .stp).")
    title = a.title or re.sub(r"\.(step|stp)$", "", step, flags=re.I)
    pkg = package_text(title, files, a.units, max(0, min(6, a.decimals)), a.open_print, a.notes)
    out = a.out or os.path.dirname(os.path.abspath(next(p for p in a.files if p.lower().endswith((".step", ".stp")))))
    # Same rule as the app's export names (src/share/htmlExport.ts exportFileName).
    base = re.sub(r"\s+", " ", re.sub(r"[^\w .-]+", " ", title)).strip()[:80].strip() or "part"
    source = WEB_VIEWER if a.web else OFFLINE_VIEWER
    if a.viewer:
        with open(a.viewer, encoding="utf-8") as f:
            viewer = f.read()
    else:
        try:
            # Its own user agent: Cloudflare turns away Python's default one ("Python-urllib").
            req = urllib.request.Request(source, headers={"User-Agent": "make-ppart.py (+https://portable.parts/llms.txt)"})
            with urllib.request.urlopen(req, timeout=60) as r:
                viewer = r.read().decode("utf-8")
        except Exception as err:
            sys.exit("Couldn't download the viewer page from %s (%s). Download it another way and give it with --viewer." % (source, err))
    path = os.path.join(out, base + (".web.ppart.html" if a.web else ".ppart.html"))
    with open(path, "w", encoding="utf-8") as f:
        f.write(with_package(viewer, pkg))
    if a.web:
        print("Web file (needs internet; for viewing in a chat window):", path, "(%d bytes)" % os.path.getsize(path))
    else:
        print("Offline file (works anywhere, no internet needed):", path, "(%d bytes)" % os.path.getsize(path))
    link = VIEWER + "#" + pkg
    print("Link (%d characters%s):" % (len(link), "; long links may not paste into email or chat" if len(link) > 8000 else ""))
    print(link if len(link) <= 64000 else "  too long to share as a link; use the file")


if __name__ == "__main__":
    main()

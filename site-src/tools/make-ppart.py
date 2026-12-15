#!/usr/bin/env python3
"""
Make a Portable Part (https://portable.parts) from a STEP model and its prints.

Python 3.8+, standard library only, so it runs in AI assistants' code sandboxes. The format is
open: https://github.com/airfield20/PortableParts/blob/main/docs/ppf-spec.md

  python make-ppart.py model.step [print.pdf drawing.dxf photo.png ...] --title "Flange rev B"

Writes one file, next to the model unless --out says otherwise:
  <title>.ppart.html       (default) the offline file: the whole viewer inside, about 13 MB plus the
                           part. Opens later and anywhere, with no internet. Make this one unless the
                           user wants to see the part in a chat window. The viewer page is downloaded
                           from portable.parts, or give a saved copy with --viewer.
  <title>.web.ppart.html   (--web) the web file: a few KB plus the part, loading the viewer from
                           portable.parts, so it needs internet. Only for showing the part in a chat
                           window, whose previews refuse files as big as the offline one.
It also prints a portable.parts link with the part inside, which opens it too.

Options: --units mm|in, --decimals N, --open-print (open on the first print, beside the model),
--notes "text" (the part's notepad).
"""
import argparse
import base64
import html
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


def small_file(pkg, title, viewer=VIEWER):
    """The small file: identical to what the Portable Parts app makes (src/share/smallExport.ts)."""
    name = html.escape(title.strip() or "Portable Part", quote=True)
    origin = re.match(r"^https?://[^/]+", viewer).group(0)
    src = viewer + ("&" if "?" in viewer else "?") + "host=1"
    return TEMPLATE.replace("@ORIGIN_JSON@", json.dumps(origin)).replace("@ORIGIN@", html.escape(origin)) \
        .replace("@SRC@", html.escape(src)).replace("@NAME@", name).replace("@PACKAGE@", pkg)


def offline_file(pkg, viewer_html):
    """The offline file: the viewer page with the package block just before </body> (spec §6)."""
    page = re.sub(r'<script type="application/json" id="sample-parts">.*?</script>\s*', "", viewer_html, flags=re.S)
    # Only a real package block: the viewer's own code also contains this tag, around a template.
    page = re.sub(r'<script type="application/octet-stream" id="pkg">\d+\.[A-Za-z0-9_-]*</script>\s*', "", page)
    at = page.rfind("</body>")
    if at < 0:
        raise ValueError("that isn't the Portable Parts viewer page")
    return page[:at] + '<script type="application/octet-stream" id="pkg">%s</script>\n' % pkg + page[at:]


TEMPLATE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Portable Parts (small file: the viewer loads from @ORIGIN@)">
<title>3D Model Machinist View - @NAME@</title>
<style>
html,body{margin:0;height:100%;background:#0f1520;color:#e8ebf0;font:16px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}
iframe{display:block;width:100%;height:100%;border:0}
[hidden]{display:none!important}
#wait{position:fixed;inset:0;z-index:1;background:#0f1520;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center}
#wait p{max-width:34em;margin:0}
#wait a{color:#9db3ff}
</style>
</head>
<body>
<script type="application/octet-stream" id="pkg">@PACKAGE@</script>
<div id="wait"><p id="msg">Opening @NAME@…</p></div>
<iframe id="viewer" title="@NAME@" src="@SRC@" allow="fullscreen; clipboard-write; screen-wake-lock"></iframe>
<script>
(function () {
  var ORIGIN = @ORIGIN_JSON@;
  var pkg = document.getElementById('pkg').textContent.trim();
  var frame = document.getElementById('viewer');
  var ready = false;
  // Send the part when the viewer says it's ready, and again when its page has loaded (whichever
  // comes first; the viewer opens only the first). postMessage to ORIGIN reaches only portable.parts.
  function send() {
    frame.contentWindow.postMessage({ type: "ppart:package", text: pkg }, ORIGIN);
  }
  addEventListener('message', function (e) {
    if (e.source !== frame.contentWindow || e.origin !== ORIGIN || !e.data || e.data.type !== "ppart:ready") return;
    ready = true;
    send();
    document.getElementById('wait').hidden = true;
  });
  frame.addEventListener('load', function () {
    try { send(); } catch (err) { /* not the viewer: the timeout below explains */ }
  });
  setTimeout(function () {
    if (ready) return;
    document.getElementById('msg').innerHTML = 'This small Portable Part opens its viewer from <a href="' + ORIGIN + '/">portable.parts</a>, so it needs an internet connection. Connect and reload, or ask the sender for the offline file, which works anywhere.';
  }, 20000);
})();
</script>
</body>
</html>
"""


def main(argv=None):
    ap = argparse.ArgumentParser(description="Make a Portable Part from a STEP model and its prints.")
    ap.add_argument("files", nargs="+", help="one .step/.stp, plus any .pdf, .dxf and images")
    ap.add_argument("--title", help="the part's title (default: the STEP file's name)")
    ap.add_argument("--units", choices=["mm", "in"], default="mm")
    ap.add_argument("--decimals", type=int, default=3)
    ap.add_argument("--open-print", action="store_true", help="open on the first print, beside the model")
    ap.add_argument("--notes", default="", help="the part's notepad text")
    ap.add_argument("--web", action="store_true", help="make the small web file (needs internet) for viewing in a chat window")
    ap.add_argument("--viewer", metavar="VIEWER_HTML", help="a saved copy of " + VIEWER + " for the offline file (default: download it)")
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
    if a.web:
        path = os.path.join(out, base + ".web.ppart.html")
        with open(path, "w", encoding="utf-8") as f:
            f.write(small_file(pkg, title))
        print("Web file (needs internet; for viewing in a chat window):", path, "(%d bytes)" % os.path.getsize(path))
    else:
        if a.viewer:
            with open(a.viewer, encoding="utf-8") as f:
                viewer = f.read()
        else:
            try:
                with urllib.request.urlopen(VIEWER, timeout=60) as r:
                    viewer = r.read().decode("utf-8")
            except Exception as err:
                sys.exit("Couldn't download the viewer from %s (%s). Give a saved copy with --viewer, or use --web "
                         "for the small file that needs internet." % (VIEWER, err))
        path = os.path.join(out, base + ".ppart.html")
        with open(path, "w", encoding="utf-8") as f:
            f.write(offline_file(pkg, viewer))
        print("Offline file (works anywhere, no internet needed):", path, "(%d bytes)" % os.path.getsize(path))
    link = VIEWER + "#" + pkg
    print("Link (%d characters%s):" % (len(link), "; long links may not paste into email or chat" if len(link) > 8000 else ""))
    print(link if len(link) <= 64000 else "  too long to share as a link; use the file")


if __name__ == "__main__":
    main()

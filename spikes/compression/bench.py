"""
M0 compression spike: deflate-raw (browser-native CompressionStream) vs Brotli (WASM, quality 11),
raw and minified STEP, over a folder of real STEP files. Prints per-file rows and a summary with
the share of files that fit each link tier (tier limits from the spec, 40 chars for domain/path).
Usage: python bench.py <folder> [more folders]
"""
import base64, glob, json, os, re, statistics, sys, zlib
import brotli

TIERS = [("QR", 1500), ("Anywhere", 2000), ("Email and chat", 8000), ("Browser only", 64000)]

def minify(text):
    if "DATA;" not in text:
        return text
    head, rest = text.split("DATA;", 1)
    data = rest.split("ENDSEC;", 1)[0]
    ents = [e.strip() for e in re.split(r";\s*(?=#\d+\s*=|$)", data) if e.strip()]
    ids = {e.split("=", 1)[0].strip(): f"#{i}" for i, e in enumerate(ents, 1)}
    out = []
    for e in ents:
        parts = re.split(r"('(?:[^']|'')*')", e)  # keep strings untouched
        parts = [p if p.startswith("'") else re.sub(r"\s+", "", p) for p in parts]
        e = "".join(parts)
        e = re.sub(r"#\d+", lambda m: ids.get(m.group(0), m.group(0)), e)
        out.append(e)
    return head + "DATA;\n" + ";\n".join(out) + ";\nENDSEC;\nEND-ISO-10303-21;\n"

def deflate(b):
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(b) + c.flush()

def chars(n):  # base64url without padding, plus the version prefix and ~40 chars of domain/path
    return (n * 4 + 2) // 3 + 2 + 40

rows = []
for folder in sys.argv[1:]:
    for path in sorted(glob.glob(os.path.join(folder, "*.st*p"))):
        raw = open(path, "rb").read()
        if b"DATA;" not in raw or len(raw) < 2000:
            continue
        mini = minify(raw.decode("latin1")).encode("latin1")
        r = {"file": os.path.basename(path), "raw": len(raw), "minified": len(mini),
             "deflate": len(deflate(raw)), "brotli": len(brotli.compress(raw, quality=11)),
             "deflate_min": len(deflate(mini)), "brotli_min": len(brotli.compress(mini, quality=11))}
        rows.append(r)

def tier(n):
    c = chars(n)
    for name, lim in TIERS:
        if c <= lim * 0.9:  # 10 % margin for link rewriting (spec: Risks)
            return name
    return "HTML file"

summary = {"files": len(rows)}
for k in ["deflate", "brotli", "deflate_min", "brotli_min"]:
    ratios = [r["raw"] / r[k] for r in rows]
    summary[k] = {"median_ratio": round(statistics.median(ratios), 2), "min_ratio": round(min(ratios), 2),
                  "max_ratio": round(max(ratios), 2), "total_bytes": sum(r[k] for r in rows)}
    counts = {}
    for r in rows:
        t = tier(r[k]); counts[t] = counts.get(t, 0) + 1
    summary[k]["tiers"] = counts
summary["brotli_vs_deflate_median_saving_pct"] = round(statistics.median([100 * (1 - r["brotli"] / r["deflate"]) for r in rows]), 1)
summary["minify_saving_after_brotli_median_pct"] = round(statistics.median([100 * (1 - r["brotli_min"] / r["brotli"]) for r in rows]), 1)
summary["minify_saving_after_deflate_median_pct"] = round(statistics.median([100 * (1 - r["deflate_min"] / r["deflate"]) for r in rows]), 1)
summary["raw_size_median"] = statistics.median(r["raw"] for r in rows)
print(json.dumps({"summary": summary, "rows": rows}, indent=1))

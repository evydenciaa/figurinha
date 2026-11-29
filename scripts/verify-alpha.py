"""Optional all-frame pixel verification; requires Pillow with animated WebP support.
Usage: python scripts/verify-alpha.py data/library/UUID/sticker.webp
No network, no account, no modification of the media.
"""
import sys
import json
import hashlib
from pathlib import Path
from PIL import Image, ImageSequence

p = Path(sys.argv[1])
with Image.open(p) as im:
    if im.format != "WEBP" or im.size != (512, 512):
        raise SystemExit("Expected a 512x512 WebP")
    frames = []
    for index, frame in enumerate(ImageSequence.Iterator(im)):
        frame.load()
        hist = frame.convert("RGBA").getchannel("A").histogram()
        frames.append({
            "index": index,
            "transparentPixels": hist[0],
            "opaquePixels": hist[255],
            "durationMs": frame.info.get("duration", 0),
        })
    ok = len(frames) > 1 and all(f["transparentPixels"] > 0 and f["opaquePixels"] > 0 for f in frames)
    print(json.dumps({
        "valid": ok,
        "frames": len(frames),
        "durationMs": sum(f["durationMs"] for f in frames),
        "minTransparentPixels": min(f["transparentPixels"] for f in frames),
        "minOpaquePixels": min(f["opaquePixels"] for f in frames),
        "bytes": p.stat().st_size,
        "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
    }, indent=2))
    if not ok:
        raise SystemExit(1)

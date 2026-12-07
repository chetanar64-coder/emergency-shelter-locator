"""
Download OpenStreetMap tiles for the Bengaluru region for offline Leaflet use.

Bounding box:
  Latitude : 12.90 to 13.10
  Longitude: 77.48 to 77.70
  Zooms    : 11 to 14

Output directory:
  Frontend/tiles/{z}/{x}/{y}.png
"""

import math
import os
import time
import urllib.error
import urllib.request

LAT_MIN = 12.90
LAT_MAX = 13.10
LON_MIN = 77.48
LON_MAX = 77.70
ZOOM_LEVELS = range(11, 15)  # 11, 12, 13, 14

TILE_URL_TEMPLATE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
USER_AGENT = "EmergencyShelterLocator-OfflineTiles/1.0 (Bengaluru Disaster Relief; local-dev)"
RATE_LIMIT_SECONDS = 0.15


def deg2num(lat_deg: float, lon_deg: float, zoom: int) -> tuple[int, int]:
    """Convert geographic coordinates (lat, lon) to slippy map tile indices (x, y)."""
    lat_rad = math.radians(lat_deg)
    n = 2.0 ** zoom
    xtile = int((lon_deg + 180.0) / 360.0 * n)
    ytile = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return xtile, ytile


def resolve_tiles_root() -> str:
    """Resolve the Frontend/tiles output directory relative to the repository root."""
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for folder in ("Frontend", "frontend"):
        candidate = os.path.join(repo_root, folder)
        if os.path.isdir(candidate):
            return os.path.join(candidate, "tiles")
    return os.path.join(repo_root, "Frontend", "tiles")


def download_tiles() -> None:
    tiles_root = resolve_tiles_root()
    os.makedirs(tiles_root, exist_ok=True)

    plan: list[tuple[int, int, int]] = []
    for z in ZOOM_LEVELS:
        x_min, y_max = deg2num(LAT_MIN, LON_MIN, z)
        x_max, y_min = deg2num(LAT_MAX, LON_MAX, z)
        for x in range(min(x_min, x_max), max(x_min, x_max) + 1):
            for y in range(min(y_min, y_max), max(y_min, y_max) + 1):
                plan.append((z, x, y))

    total = len(plan)
    downloaded = 0
    skipped = 0
    failed = 0

    print(f"Target directory : {tiles_root}")
    print(f"Zoom levels      : {list(ZOOM_LEVELS)}")
    print(f"Total tiles      : {total}")
    print("-" * 55)

    for idx, (z, x, y) in enumerate(plan, start=1):
        out_dir = os.path.join(tiles_root, str(z), str(x))
        out_path = os.path.join(out_dir, f"{y}.png")

        if os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
            skipped += 1
            continue

        os.makedirs(out_dir, exist_ok=True)
        url = TILE_URL_TEMPLATE.format(z=z, x=x, y=y)
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})

        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = resp.read()
            with open(out_path, "wb") as f:
                f.write(data)
            downloaded += 1
            if downloaded % 25 == 0 or idx == total:
                print(f"[{idx}/{total}] Downloaded {downloaded} | Skipped {skipped} | Failed {failed}")
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            failed += 1
            print(f"[{idx}/{total}] Failed z={z} x={x} y={y}: {exc}")

        time.sleep(RATE_LIMIT_SECONDS)

    print("-" * 55)
    print(f"Done! Downloaded: {downloaded}, Skipped (existing): {skipped}, Failed: {failed}")


if __name__ == "__main__":
    download_tiles()

"""Pack the futures-only observations and the dashboard into one offline HTML file."""
import csv
import gzip
import math
import html
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "futures.csv.gz"
OUTPUT = ROOT / "Nifty VWAP Lab.html"
SOURCE = Path.home() / "Downloads" / "nifty_5m_active_futures_with_spot.csv"


def candle(dt, high, low, close, volume):
    h, l, c, v = map(float, (high, low, close, volume))
    if (not all(map(math.isfinite, (h, l, c, v))) or
            not (0 < l <= c <= h) or v < 0 or dt.minute % 5 or dt.second):
        raise ValueError(f"Bad candle at {dt}")
    return (dt.date().isoformat(), dt.hour * 60 + dt.minute), (h, l, c, v)


def read_source(path):
    bars = {}
    with path.open(encoding="utf-8-sig", newline="") as file:
        for r in csv.DictReader(file):
            key, value = candle(datetime.fromisoformat(r['datetime']), r['high'], r['low'], r['close'], r['volume'])
            if key in bars:
                raise ValueError(f"Duplicate timestamp {key}")
            bars[key] = value
    return bars


def pack(bars):
    return ''.join(f'{date},{minute},{h},{l},{c},{v}\n'
                   for (date, minute), (h, l, c, v) in sorted(bars.items()))


def read_cache():
    if not CACHE.exists():
        return read_source(SOURCE)
    with gzip.open(CACHE, 'rt', encoding='ascii') as file:
        return {(d, int(t)): tuple(map(float, values)) for d, t, *values in csv.reader(file)}


def build(bars, source="Offline CSV", detail="Original futures file from Downloads. No fresh API download in this view."):
    data = pack(bars)
    template = (ROOT / "dashboard.html.in").read_text(encoding="utf-8")
    template = template.replace("Historical data</button>", html.escape(source)+"</button>").replace("<body>", '<body data-source="'+html.escape(detail)+'">')
    for asset in ["style.css", "engine.js", "app.js"]:
        template = template.replace("{{" + asset + "}}", (ROOT / asset).read_text(encoding="utf-8"))
    output = template.replace("{{DATA}}", data)
    if not bars or "{{DATA}}" not in template:
        raise ValueError("Missing data or template")
    temp = OUTPUT.with_suffix(".html.tmp")
    temp.write_text(output, encoding='utf-8', newline='\n')
    cache = CACHE if source == "Offline CSV" else ROOT / "fyers-only.csv.gz"
    tmp = cache.with_suffix(".tmp")
    tmp.write_bytes(gzip.compress(data.encode("ascii"), compresslevel=4, mtime=0))
    tmp.replace(cache)
    temp.replace(OUTPUT)
    print(f"Packed {len(bars):,} candles from {min(bars)[0]} through {max(bars)[0]} into {OUTPUT.name}")


if __name__ == "__main__":
    build(read_cache())

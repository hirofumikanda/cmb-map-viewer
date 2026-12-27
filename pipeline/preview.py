"""全天図を1枚のPNGに出力する。

使い方: python pipeline/preview.py wmap
"""
import argparse

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

from healpix_io import load_map
from projection import pixel_centers, sample
from sources import DATA_DIR, SOURCES

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", choices=SOURCES)
    p.add_argument("--width", type=int, default=2048)
    p.add_argument("--range", type=float, default=300, help="表示範囲 ±μK")
    a = p.parse_args()
    src = SOURCES[a.source]
    img = sample(load_map(src), *pixel_centers(-180, 90, 360 / a.width, a.width, a.width // 2))

    fig, ax = plt.subplots(figsize=(14, 7.2), layout="constrained")
    im = ax.imshow(img, extent=(-180, 180, -90, 90), cmap="RdYlBu_r", vmin=-a.range, vmax=a.range)
    ticks = range(-180, 181, 60)
    ax.set_xticks(ticks, [f"{-t % 360}°" for t in ticks])
    ax.set_yticks(range(-90, 91, 30))
    ax.set(title=src.title, xlabel="Galactic longitude l", ylabel="Galactic latitude b")
    fig.colorbar(im, label="ΔT [μK]", shrink=0.8)
    out = DATA_DIR / "preview" / f"{src.id}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out, dpi=110)
    print(out)

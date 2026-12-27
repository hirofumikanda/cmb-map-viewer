"""HEALPixマップを数値タイル(PNG)のピラミッドにする。

使い方: python pipeline/tile.py wmap [--projection mollweide]

出力先: viewer/public/tiles/{id}(正距円筒)、{id}-mollweide(モルワイデ)
        モルワイデでは、楕円に掛からないタイルは作らない。

タイル: {z}/{x}/{y}.png、256px+周囲1pxの余白(258px四方)、z0は横2×縦1枚、原点は左上。
        余白は隣のタイルと同じ値で、拡大時の補間を境界でつなぐためのもの。
画素:   R*256+G = 量子化値q、B = 0なら欠損、1〜255なら信頼度0〜1(マスクなしは常に255)。
復元:   μK = offset + scale * q
"""
import argparse
import json
import os
import time
import warnings
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import healpy as hp
import numpy as np
from PIL import Image

from healpix_io import load_map, load_mask
from projection import PROJECTIONS, MapProjection, pixel_centers, sample
from sources import SOURCES

TILE_SIZE = 256
GUTTER = 1
QMAX = 65535
TILES_DIR = Path(__file__).resolve().parent.parent / "viewer" / "public" / "tiles"


EQUIRECTANGULAR = PROJECTIONS["equirectangular"]


def resolution(z: int, proj: MapProjection = EQUIRECTANGULAR) -> float:
    """1画素あたりの度数。"""
    return 2 * proj.half_height / TILE_SIZE / 2**z


def tile_exists(z: int, tx: int, ty: int, proj: MapProjection) -> bool:
    """タイル内で中心に最も近い点が楕円の内側にあるか。viewer/src/tiles.ts と同じ判定。"""
    if not proj.ellipse:
        return True
    n = 2**z
    u = np.clip(0, tx / n - 1, (tx + 1) / n - 1)
    v = np.clip(0, 1 - 2 * (ty + 1) / n, 1 - 2 * ty / n)
    return bool(u * u + v * v < 1)


def max_zoom(nside: int, proj: MapProjection = EQUIRECTANGULAR) -> int:
    """タイル画素がHEALPix画素より細かくなる最小のズーム。"""
    z = 0
    while resolution(z, proj) > hp.nside2resol(nside, arcmin=True) / 60:
        z += 1
    return z


def degrade(m: np.ndarray) -> np.ndarray:
    """Nsideを半分にする。NESTEDでは連続する4画素が1つの親画素に対応する。"""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # 4画素すべて欠損
        out = np.empty(m.size // 4, dtype=np.float32)
        step = 1 << 18  # nanmeanは入力を複製するので、分割してメモリを抑える
        for i in range(0, out.size, step):
            out[i : i + step] = np.nanmean(
                m[4 * i : 4 * (i + step)].reshape(-1, 4), axis=1, dtype=np.float32
            )
        return out


def encode(v: np.ndarray, offset: float, scale: float, confidence=1.0) -> np.ndarray:
    ok = np.isfinite(v)
    q = np.rint((np.where(ok, v, offset).astype(np.float64) - offset) / scale)
    q = np.clip(q, 0, QMAX).astype(np.uint16)
    return np.dstack([q >> 8, q & 255, np.where(ok, 1 + np.rint(254 * np.clip(confidence, 0, 1)), 0)]).astype(np.uint8)


def decode(rgb: np.ndarray, offset: float, scale: float) -> np.ndarray:
    q = rgb[..., 0].astype(np.float64) * 256 + rgb[..., 1]
    return np.where(rgb[..., 2] > 0, offset + scale * q, np.nan)


def tile_xy(z: int, tx: int, ty: int, proj: MapProjection = EQUIRECTANGULAR):
    r = resolution(z, proj)
    top = proj.half_height
    n = TILE_SIZE + 2 * GUTTER
    x, y = pixel_centers(
        -2 * top + (tx * TILE_SIZE - GUTTER) * r, top - (ty * TILE_SIZE - GUTTER) * r, r, n, n
    )
    return x, np.clip(y, -top + r / 2, top - r / 2)  # 極の外側は端の行を繰り返す


def build(
    m: np.ndarray,
    out: Path,
    info: dict,
    mask: np.ndarray | None = None,
    projection: str = "equirectangular",
) -> dict:
    proj = PROJECTIONS[projection]
    top = proj.half_height
    lo, hi = float(np.nanmin(m)), float(np.nanmax(m))
    offset, scale = lo, (hi - lo) / QMAX or 1.0
    zmax = max_zoom(hp.npix2nside(m.size), proj)
    meta = {
        **info,
        "unit": "uK",
        "frame": "galactic",
        "projection": projection,
        "extent": [-2 * top, -top, 2 * top, top],
        "tileSize": TILE_SIZE,
        "gutter": GUTTER,
        "minZoom": 0,
        "maxZoom": zmax,
        "nside": hp.npix2nside(m.size),
        "offset": offset,
        "scale": scale,
        "dataRange": [lo, hi],
        "hasMask": mask is not None,
    }
    with ThreadPoolExecutor(os.cpu_count()) as pool:
        for z in range(zmax, -1, -1):

            def write(txy, level=m, conf=mask, z=z):
                tx, ty = txy
                s = sample(level, *tile_xy(z, tx, ty, proj), conf, proj.to_lb)
                v, c = (s, 1.0) if conf is None else s
                rgb = encode(v, offset, scale, c)
                Image.fromarray(rgb).save(out / str(z) / str(tx) / f"{ty}.png")

            tiles = [(tx, ty) for tx in range(2 << z) for ty in range(1 << z)]
            tiles = [t for t in tiles if tile_exists(z, *t, proj)]
            for tx in range(2 << z):
                (out / str(z) / str(tx)).mkdir(parents=True, exist_ok=True)
            list(pool.map(write, tiles))
            print(f"z{z}: {len(tiles)}枚", flush=True)
            if z:
                m = degrade(m)
                mask = None if mask is None else degrade(mask)
    # 途中で失敗したタイル群を使わないよう、最後に書く
    (out / "metadata.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n")
    return meta


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("source", choices=SOURCES)
    p.add_argument("--projection", choices=PROJECTIONS, help="省略すると全図法")
    a = p.parse_args()
    src = SOURCES[a.source]
    m, mask = load_map(src), load_mask(src)
    while hp.npix2nside(m.size) > (src.tile_nside or src.nside):
        m = degrade(m)
        mask = None if mask is None else degrade(mask)
    for name in [a.projection] if a.projection else PROJECTIONS:
        t = time.time()
        out = TILES_DIR / (src.id if name == "equirectangular" else f"{src.id}-{name}")
        info = {"id": src.id, "title": src.title, "source": src.url}
        meta = build(m, out, info, mask, name)
        print(json.dumps(meta, indent=2, ensure_ascii=False))
        print(f"{out}  {time.time() - t:.1f}秒", flush=True)

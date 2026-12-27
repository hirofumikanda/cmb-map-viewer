"""HEALPixマップを数値タイル(PNG)のピラミッドにする。

使い方: python pipeline/tile.py wmap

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
from projection import pixel_centers, sample
from sources import SOURCES

TILE_SIZE = 256
GUTTER = 1
QMAX = 65535
TILES_DIR = Path(__file__).resolve().parent.parent / "viewer" / "public" / "tiles"


def resolution(z: int) -> float:
    """1画素あたりの度数。"""
    return 180 / TILE_SIZE / 2**z


def max_zoom(nside: int) -> int:
    """タイル画素がHEALPix画素より細かくなる最小のズーム。"""
    z = 0
    while resolution(z) > hp.nside2resol(nside, arcmin=True) / 60:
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


def tile_xy(z: int, tx: int, ty: int):
    r = resolution(z)
    n = TILE_SIZE + 2 * GUTTER
    x, y = pixel_centers(
        -180 + (tx * TILE_SIZE - GUTTER) * r, 90 - (ty * TILE_SIZE - GUTTER) * r, r, n, n
    )
    return x, np.clip(y, -90 + r / 2, 90 - r / 2)  # 極の外側は端の行を繰り返す


def build(m: np.ndarray, out: Path, info: dict, mask: np.ndarray | None = None) -> dict:
    lo, hi = float(np.nanmin(m)), float(np.nanmax(m))
    offset, scale = lo, (hi - lo) / QMAX or 1.0
    zmax = max_zoom(hp.npix2nside(m.size))
    meta = {
        **info,
        "unit": "uK",
        "frame": "galactic",
        "xAxis": "x = -l",
        "extent": [-180, -90, 180, 90],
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
                s = sample(level, *tile_xy(z, tx, ty), conf)
                v, c = (s, 1.0) if conf is None else s
                rgb = encode(v, offset, scale, c)
                Image.fromarray(rgb).save(out / str(z) / str(tx) / f"{ty}.png")

            tiles = [(tx, ty) for tx in range(2 << z) for ty in range(1 << z)]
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
    src = SOURCES[p.parse_args().source]
    t = time.time()
    out = TILES_DIR / src.id
    meta = build(
        load_map(src), out, {"id": src.id, "title": src.title, "source": src.url}, load_mask(src)
    )
    print(json.dumps(meta, indent=2, ensure_ascii=False))
    print(f"{out}  {time.time() - t:.1f}秒")

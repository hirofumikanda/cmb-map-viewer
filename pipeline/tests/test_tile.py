import json
import os
from concurrent.futures import ThreadPoolExecutor

import healpy as hp
import numpy as np
import pytest
from PIL import Image

from healpix_io import load_map, load_mask
from sources import SOURCES
from projection import PROJECTIONS
from tile import QMAX, TILES_DIR, build, decode, degrade, encode, max_zoom, tile_exists


def read(root, meta, z, tx, ty, with_confidence=False):
    rgb = np.asarray(Image.open(root / str(z) / str(tx) / f"{ty}.png"))
    assert rgb.shape == (258, 258, 3)
    v = decode(rgb, meta["offset"], meta["scale"])
    return (v, (rgb[..., 2] - 1.0) / 254) if with_confidence else v


def expected_mollweide(maps, z, tx, ty):
    """healpyに付属のモルワイデ図法(天球を内側から見た向き)で計算した期待値。楕円の外はNaN。"""
    i = np.arange(-1, 257) + 0.5
    n = 256 * 2**z
    x, y = np.meshgrid(2 * (tx * 256 + i) / n - 2, 1 - 2 * (ty * 256 + i) / n)
    inside = (x / 2) ** 2 + y**2 < 1 - 1e-9
    theta, phi = hp.projector.MollweideProj().xy2ang(x[inside], y[inside])
    pix, w = hp.get_interp_weights(hp.get_nside(maps[0]), theta, phi, nest=True)
    out = []
    for m in maps:
        v = np.full(x.shape, np.nan)
        v[inside] = (m[pix] * w).sum(axis=0)
        out.append(v)
    return out


def expected(maps, z, tx, ty):
    """projection.pyを使わず、規約から直接計算した期待値。"""
    r = 180 / 256 / 2**z
    i = np.arange(-1, 257) + 0.5  # 余白1pxを含む
    l = 180 - (tx * 256 + i) * r  # 左端がl=180、右へ減少
    b = np.clip(90 - (ty * 256 + i) * r, -90 + r / 2, 90 - r / 2)
    ll, bb = np.meshgrid(l, b)
    nside = hp.get_nside(maps[0])
    pix, w = hp.get_interp_weights(nside, np.radians(90 - bb), np.radians(ll % 360), nest=True)
    return [(m[pix] * w).sum(axis=0) for m in maps]


def test_max_zoom():
    assert (max_zoom(512), max_zoom(2048)) == (3, 5)


def test_tile_exists_covers_ellipse():
    """作らないタイルには、楕円の内側の画素が1つもない。"""
    proj = PROJECTIONS["mollweide"]
    n, i = 256 * 8, np.arange(256) + 0.5
    for tx in range(16):
        for ty in range(8):
            x, y = np.meshgrid((tx * 256 + i) / n - 1, 1 - 2 * (ty * 256 + i) / n)
            assert (x**2 + y**2 < 1).any() == tile_exists(3, tx, ty, proj), (tx, ty)


def test_encode_roundtrip_and_missing():
    v = np.array([[-500.0, 0.0, 123.456, 1000.0, np.nan]])
    scale = 1500 / QMAX
    d = decode(encode(v, -500, scale), -500, scale)
    assert np.isnan(d[0, 4])
    assert np.abs(d[0, :4] - v[0, :4]).max() <= scale / 2 + 1e-9


def test_degrade_ignores_missing():
    m = np.full(48, np.nan)
    m[:2] = [1, 3]
    d = degrade(m)
    assert d[0] == 2 and np.isnan(d[1:]).all()


def test_build_synthetic(tmp_path):
    m = np.random.default_rng(0).normal(0, 80, hp.nside2npix(128)).astype(np.float32)
    m[100] = np.nan
    meta = build(m, tmp_path, {})
    assert meta["maxZoom"] == 1
    n_nan = sum(np.isnan(read(tmp_path, meta, 1, x, y)).sum() for x in range(4) for y in range(2))
    assert n_nan > 0
    assert len(list(tmp_path.rglob("*.png"))) == 2 + 8


def test_mask(tmp_path):
    """北半球だけ信頼できるマスクが、上側のタイルにだけ現れる。"""
    m = np.random.default_rng(2).normal(0, 80, hp.nside2npix(128)).astype(np.float32)
    lat = hp.pix2ang(128, np.arange(m.size), nest=True, lonlat=True)[1]
    meta = build(m, tmp_path, {}, (lat > 0).astype(np.float32))
    assert meta["hasMask"]
    for x in range(4):
        v, north = read(tmp_path, meta, 1, x, 0, with_confidence=True)
        _, south = read(tmp_path, meta, 1, x, 1, with_confidence=True)
        assert np.isfinite(v).all()
        assert (north[:-5] == 1).all() and (south[5:] == 0).all()


def test_gutter_matches_neighbours(tmp_path):
    m = np.random.default_rng(1).normal(0, 80, hp.nside2npix(128)).astype(np.float32)
    meta = build(m, tmp_path, {})
    t = {(x, y): read(tmp_path, meta, 1, x, y) for x in range(4) for y in range(2)}
    tol = meta["scale"] * 1.01
    for (x, y), a in t.items():
        right = t[(x + 1) % 4, y]  # 右端は左端に回り込む
        assert np.abs(a[1:-1, -1] - right[1:-1, 1]).max() <= tol
        assert np.abs(a[1:-1, -2] - right[1:-1, 0]).max() <= tol
    for x in range(4):
        assert np.abs(t[x, 0][-1] - t[x, 1][1]).max() <= tol
        assert np.abs(t[x, 0][-2] - t[x, 1][0]).max() <= tol


@pytest.mark.parametrize("projection", PROJECTIONS)
@pytest.mark.parametrize("sid", SOURCES)
def test_generated_tiles_match_source(sid, projection):
    """生成済みの全タイルを、元データから独立に計算した値と比較する。"""
    moll = projection == "mollweide"
    root = TILES_DIR / (f"{sid}-mollweide" if moll else sid)
    reference = expected_mollweide if moll else expected
    proj = PROJECTIONS[projection]
    if not (root / "metadata.json").exists() or not SOURCES[sid].path.exists():
        pytest.skip("未生成")
    meta = json.loads((root / "metadata.json").read_text())
    zmax = meta["maxZoom"]
    m, mask = load_map(SOURCES[sid]), load_mask(SOURCES[sid])
    assert meta["hasMask"] == (mask is not None)
    assert np.isfinite(m).all()
    while hp.get_nside(m) > meta["nside"]:
        m = m.reshape(-1, 4).mean(axis=1)
        mask = mask.reshape(-1, 4).mean(axis=1, dtype=np.float32)
    assert meta["nside"] == (SOURCES[sid].tile_nside or SOURCES[sid].nside)
    grid = {
        z: [(x, y) for x in range(2 << z) for y in range(1 << z) if tile_exists(z, x, y, proj)]
        for z in range(zmax + 1)
    }
    assert len(list(root.rglob("*.png"))) == sum(map(len, grid.values()))
    with ThreadPoolExecutor(os.cpu_count()) as pool:
        for z in range(zmax, -1, -1):

            def error(t, m=m, mask=mask, z=z):
                v, c = read(root, meta, z, *t, with_confidence=True)
                want = reference([m] if mask is None else [m, mask], z, *t)
                conf = 1 if mask is None else want[1]
                assert np.nanmax(np.abs(c - conf)) <= 0.5 / 254 + 1e-5, (z, *t)
                return np.nanmax(np.abs(v - want[0])), z, *t

            worst = max(pool.map(error, grid[z]))
            assert worst[0] <= meta["scale"] / 2 + 2e-3, worst  # 2e-3はfloat32平均の丸め
            if z:
                # 欠損がないことは確認済みなので、単純平均でよい
                m = m.reshape(-1, 4).mean(axis=1)
                if mask is not None:
                    mask = mask.reshape(-1, 4).mean(axis=1, dtype=np.float32)

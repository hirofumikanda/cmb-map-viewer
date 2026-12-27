"""地図平面(x, y)[度]と銀河座標(l, b)[度]の変換。

天球を内側から見る慣例に従い、銀経は左向きに増加する: x = -l。
xは[-180, 180]で、中心が銀河中心。yは銀緯bで上が北。
座標の規約はこのファイルと viewer/src/projection.ts で定義する。
"""
from dataclasses import dataclass
from typing import Callable

import healpy as hp
import numpy as np


def xy_to_lb(x, y):
    return np.mod(-np.asarray(x, dtype=float), 360.0), np.asarray(y, dtype=float)


def lb_to_xy(l, b):
    return 180.0 - np.mod(np.asarray(l, dtype=float) + 180.0, 360.0), np.asarray(b, dtype=float)


# 面積が正距円筒の中心付近と等しくなる縮尺(1単位 ≒ 1度)。楕円の半径は 2A × A
MOLLWEIDE_A = np.sqrt(2) * 180 / np.pi


def mollweide_to_lb(x, y):
    """モルワイデ図法。楕円の外側は、同じ高さの縁の経度(上下は極)に寄せる。"""
    s = np.clip(np.asarray(y, dtype=float) / MOLLWEIDE_A, -1, 1)
    t = np.arcsin(s)
    b = np.degrees(np.arcsin(np.clip((2 * t + np.sin(2 * t)) / np.pi, -1, 1)))
    c = np.maximum(np.cos(t), 1e-9)
    return xy_to_lb(np.clip(90 * np.asarray(x, dtype=float) / (MOLLWEIDE_A * c), -180, 180), b)


@dataclass(frozen=True)
class MapProjection:
    half_height: float  # 地図の範囲は x: ±2*half_height、y: ±half_height
    to_lb: Callable
    ellipse: bool  # 楕円の外側にはデータがない


PROJECTIONS = {
    "equirectangular": MapProjection(90.0, xy_to_lb, False),
    "mollweide": MapProjection(float(MOLLWEIDE_A), mollweide_to_lb, True),
}


def pixel_centers(x0, y0, res, width, height):
    """左上が(x0, y0)、1画素がres度の画像の、各画素中心の(x, y)。"""
    x = x0 + (np.arange(width) + 0.5) * res
    y = y0 - (np.arange(height) + 0.5) * res
    return np.meshgrid(x, y)


def sample(m: np.ndarray, x, y, mask: np.ndarray | None = None, to_lb: Callable = xy_to_lb):
    """NESTEDマップを双一次補間で標本化する。maskを渡すと(値, 信頼度)を返す。

    最も重い画素が欠損ならNaN。それ以外は、有効な画素だけで重みを正規化する。
    """
    l, b = to_lb(x, y)
    pix, w = hp.get_interp_weights(hp.npix2nside(m.size), l, b, nest=True, lonlat=True)
    v = m[pix]
    ok = np.isfinite(v)
    if ok.all():
        value = (v * w).sum(axis=0)
    else:
        total = np.where(ok, w, 0).sum(axis=0)
        value = np.where(ok, v * w, 0).sum(axis=0) / np.where(total > 0, total, 1)
        heaviest_ok = np.take_along_axis(ok, w.argmax(axis=0)[None], axis=0)[0]
        value = np.where(heaviest_ok, value, np.nan)
    if mask is None:
        return value
    return value, (mask[pix] * w).sum(axis=0)

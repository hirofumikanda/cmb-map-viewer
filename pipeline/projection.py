"""地図平面(x, y)[度]と銀河座標(l, b)[度]の変換。

天球を内側から見る慣例に従い、銀経は左向きに増加する: x = -l。
xは[-180, 180]で、中心が銀河中心。yは銀緯bで上が北。
座標の規約はこのファイルだけで定義する。
"""
import healpy as hp
import numpy as np


def xy_to_lb(x, y):
    return np.mod(-np.asarray(x, dtype=float), 360.0), np.asarray(y, dtype=float)


def lb_to_xy(l, b):
    return 180.0 - np.mod(np.asarray(l, dtype=float) + 180.0, 360.0), np.asarray(b, dtype=float)


def pixel_centers(x0, y0, res, width, height):
    """左上が(x0, y0)、1画素がres度の画像の、各画素中心の(x, y)。"""
    x = x0 + (np.arange(width) + 0.5) * res
    y = y0 - (np.arange(height) + 0.5) * res
    return np.meshgrid(x, y)


def sample(m: np.ndarray, x, y, mask: np.ndarray | None = None):
    """NESTEDマップを双一次補間で標本化する。maskを渡すと(値, 信頼度)を返す。

    最も重い画素が欠損ならNaN。それ以外は、有効な画素だけで重みを正規化する。
    """
    l, b = xy_to_lb(x, y)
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

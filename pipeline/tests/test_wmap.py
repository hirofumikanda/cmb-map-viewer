"""実データによる確認。未取得ならスキップする。"""
import healpy as hp
import numpy as np
import pytest

from healpix_io import load_map
from projection import lb_to_xy, pixel_centers, sample
from sources import SOURCES

SRC = SOURCES["wmap"]
pytestmark = pytest.mark.skipif(not SRC.path.exists(), reason="WMAP未取得")


@pytest.fixture(scope="module")
def wmap():
    return load_map(SRC)


def test_units_and_validity(wmap):
    assert wmap.size == hp.nside2npix(512)
    assert np.isfinite(wmap).all()
    assert abs(wmap.mean()) < 5
    assert 40 < wmap.std() < 120  # CMBの揺らぎは数十μK


def test_loader_matches_astropy(wmap):
    from astropy.io import fits

    reference = fits.getdata(SRC.path, 1)["TEMPERATURE"] * 1000
    assert np.allclose(wmap, reference, rtol=1e-6, atol=0)


def test_cold_spot(wmap):
    """コールドスポットが投影後の正しい位置にあり、左右・上下の鏡像位置にはない。"""
    x, y = pixel_centers(-180, 90, 0.25, 1440, 720)
    img = sample(wmap, x, y)

    def disc_mean(px, py):
        d = np.hypot((x - px) * np.cos(np.radians(py)), y - py)
        return img[d < 4].mean()

    cx, cy = lb_to_xy(209, -57)
    spot = disc_mean(cx, cy)
    assert spot < -50
    for px, py in [(-cx, cy), (cx, -cy), (-cx, -cy)]:
        assert spot < disc_mean(px, py) - 40

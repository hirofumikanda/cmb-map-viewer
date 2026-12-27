import healpy as hp
import numpy as np
import pytest

from projection import lb_to_xy, pixel_centers, sample, xy_to_lb


@pytest.mark.parametrize("l,b,x", [(0, 0, 0), (90, 10, -90), (270, -10, 90), (209, -57, 151)])
def test_known_positions(l, b, x):
    assert lb_to_xy(l, b) == (x, b)
    assert xy_to_lb(x, b) == (l, b)


def test_pixel_centers_cover_sky():
    x, y = pixel_centers(-180, 90, 1, 360, 180)
    assert x.shape == (180, 360)
    assert (x[0, 0], x[0, -1], y[0, 0], y[-1, 0]) == (-179.5, 179.5, 89.5, -89.5)


def test_sample_orientation():
    """l=90, b=45付近だけ明るい合成マップが、画像の左上側に現れる。"""
    nside = 64
    m = np.zeros(hp.nside2npix(nside), dtype=np.float32)
    m[hp.query_disc(nside, hp.ang2vec(90, 45, lonlat=True), np.radians(5), nest=True)] = 1
    x, y = pixel_centers(-180, 90, 1, 360, 180)
    img = sample(m, x, y)
    assert x[img > 0].mean() == pytest.approx(-90, abs=0.5)
    assert y[img > 0].mean() == pytest.approx(45, abs=1)

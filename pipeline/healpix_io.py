"""HEALPix FITSから1列を読み、float32配列(NESTED)にする。"""
import numpy as np
from astropy.io import fits

from sources import Source

CHUNK = 1 << 18  # 行数


def load_map(src: Source) -> np.ndarray:
    """温度[μK]。欠損画素はNaN。"""
    return load_column(src, src.column, src.to_microkelvin)


def load_mask(src: Source) -> np.ndarray | None:
    """信頼度(0〜1)。値はほぼ0か1なので、float16で容量を抑える。"""
    return load_column(src, src.mask_column, dtype=np.float16) if src.mask_column else None


def load_column(src: Source, column: str, factor: float = 1, dtype=np.float32) -> np.ndarray:
    npix = 12 * src.nside**2
    with fits.open(src.path) as hdul:
        hdu = hdul[1]
        h = hdu.header
        if h["ORDERING"].strip() != "NESTED" or h["NSIDE"] != src.nside:
            raise ValueError(f"想定外のヘッダ: {h['ORDERING']}, NSIDE={h['NSIDE']}")
        if h["NAXIS2"] != npix:
            raise ValueError(f"行数が {npix} ではありません: {h['NAXIS2']}")
        row = hdu.columns.dtype.newbyteorder(">")
        if row.itemsize != h["NAXIS1"]:
            raise ValueError(f"行の長さが想定と違います: {row.itemsize} / {h['NAXIS1']}")
        start = hdu.fileinfo()["datLoc"]
    out = np.empty(npix, dtype=dtype)
    # メモリマップはファイル全体(2GB)が常駐し得るので、分割して普通に読む
    with open(src.path, "rb") as f:
        f.seek(start)
        for i in range(0, npix, CHUNK):
            v = np.fromfile(f, row, min(CHUNK, npix - i))[column].astype(np.float32)
            v[~np.isfinite(v) | (v < -1e30)] = np.nan  # HEALPixの欠損値は-1.6375e30
            out[i : i + CHUNK] = v * np.float32(factor)
    return out

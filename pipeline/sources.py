"""使用するCMBマップの定義。"""
from dataclasses import dataclass
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"


@dataclass(frozen=True)
class Source:
    id: str
    title: str
    url: str
    size: int  # バイト数(ダウンロードの完全性確認用)
    column: str
    to_microkelvin: float  # 元の単位からμKへの係数
    nside: int
    mask_column: str | None = None  # 信頼度マスク(1=信頼できる、0=前景の影響が強い)

    @property
    def path(self) -> Path:
        return DATA_DIR / self.id / self.url.rsplit("/", 1)[-1]


SOURCES = {
    s.id: s
    for s in [
        Source(
            id="wmap",
            title="WMAP 9-year ILC",
            url="https://lambda.gsfc.nasa.gov/data/map/dr5/dfp/ilc/wmap_ilc_9yr_v5.fits",
            size=25_174_080,
            column="TEMPERATURE",
            to_microkelvin=1e3,  # mK
            nside=512,
        ),
        Source(
            id="planck",
            title="Planck 2018 SMICA",
            url="https://irsa.ipac.caltech.edu/data/Planck/release_3/all-sky-maps/maps/component-maps/cmb/COM_CMB_IQU-smica_2048_R3.00_full.fits",
            size=2_013_312_960,
            column="I_STOKES",
            to_microkelvin=1e6,  # K
            nside=2048,
            mask_column="TMASK",
        ),
    ]
}

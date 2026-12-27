"""使用するCMBマップの定義。"""
from dataclasses import dataclass, replace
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
    tile_nside: int | None = None  # タイル化の前に落とす解像度(省略時は元のまま)
    data_dir: str | None = None  # 元データの置き場所(省略時はid)

    @property
    def path(self) -> Path:
        return DATA_DIR / (self.data_dir or self.id) / self.url.rsplit("/", 1)[-1]


WMAP = Source(
    id="wmap",
    title="WMAP 9-year ILC",
    url="https://lambda.gsfc.nasa.gov/data/map/dr5/dfp/ilc/wmap_ilc_9yr_v5.fits",
    size=25_174_080,
    column="TEMPERATURE",
    to_microkelvin=1e3,  # mK
    nside=512,
)
PLANCK = Source(
    id="planck",
    title="Planck 2018 SMICA",
    url="https://irsa.ipac.caltech.edu/data/Planck/release_3/all-sky-maps/maps/component-maps/cmb/COM_CMB_IQU-smica_2048_R3.00_full.fits",
    size=2_013_312_960,
    column="I_STOKES",
    to_microkelvin=1e6,  # K
    nside=2048,
    mask_column="TMASK",
)
# 偏光は温度と同じファイルに入っている。角度の規約はHEALPix(COSMO)で、IAUとはUの符号が逆。
# 細かい構造はほぼ雑音なので、解像度を1段階落としてからタイルにする。
PLANCK_Q, PLANCK_U = (
    replace(
        PLANCK,
        id=f"planck-{c.lower()}",
        title=f"Planck 2018 SMICA Stokes {c}",
        column=f"{c}_STOKES",
        mask_column="PMASK",
        tile_nside=1024,
        data_dir="planck",
    )
    for c in "QU"
)

SOURCES = {s.id: s for s in [WMAP, PLANCK, PLANCK_Q, PLANCK_U]}

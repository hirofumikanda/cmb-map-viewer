"""ビューワに表示する天体の一覧を作る。座標はNED(NASA/IPAC)から取得し、銀河座標に変換する。

使い方: python pipeline/objects.py
"""
import json
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import astropy.units as u
from astropy.coordinates import SkyCoord

OUT = Path(__file__).resolve().parent.parent / "viewer" / "src" / "objects.json"

# (NEDでの名前, 表示名)。重なったときは上にあるものを優先して表示する
NAMES = [
    ("Sgr A*", "銀河中心(いて座A*)"),
    ("Large Magellanic Cloud", "大マゼラン雲"),
    ("M31", "アンドロメダ銀河"),
    ("M1", "かに星雲"),
    ("M42", "オリオン大星雲"),
    ("Abell 1656", "かみのけ座銀河団"),
    ("3C 273", "3C 273"),
    ("Centaurus A", "ケンタウルス座A"),
    ("Small Magellanic Cloud", "小マゼラン雲"),
    ("M87", "M87(おとめ座銀河団)"),
    ("Abell 426", "ペルセウス座銀河団"),
    ("Cassiopeia A", "カシオペヤ座A"),
    ("Cygnus A", "はくちょう座A"),
    ("NGC 3372", "イータカリーナ星雲"),
    ("M33", "さんかく座銀河"),
    ("Fornax A", "ろ座A"),
    ("Abell 3558", "シャプレー超銀河団(中心部)"),
    ("M82", "M82"),
    ("3C 279", "3C 279"),
]
# 天体ではなくCMBの模様。中心は Cruz et al. (2005) の l=209°, b=−57°
COLD_SPOT = {"name": "コールドスポット", "l": 209.0, "b": -57.0}


def resolve(name: str) -> dict:
    url = "https://ned.ipac.caltech.edu/srs/ObjectLookup?" + urllib.parse.urlencode({"name": name})
    with urllib.request.urlopen(url, timeout=40) as res:
        return json.load(res)


def lookup(item: tuple[str, str]) -> dict:
    query, label = item
    r = resolve(query)
    if not r.get("Preferred"):
        raise LookupError(f"NEDで見つかりません: {query}")
    p = r["Preferred"]["Position"]
    g = SkyCoord(p["RA"] * u.deg, p["Dec"] * u.deg, frame="icrs").galactic
    print(f"{query:24s} {r['Preferred']['Name']:28s} l={g.l.deg:8.3f} b={g.b.deg:8.3f}")
    return {"name": label, "l": round(g.l.deg, 3), "b": round(g.b.deg, 3)}


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as pool:
        objects = [COLD_SPOT, *pool.map(lookup, NAMES)]
    rows = ",\n".join("  " + json.dumps(o, ensure_ascii=False) for o in objects)
    OUT.write_text(f"[\n{rows}\n]\n")
    print(OUT)

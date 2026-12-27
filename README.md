# CMB Map Viewer

宇宙マイクロ波背景放射(CMB)の全天図を、ブラウザで拡大・移動して見られるビューワです。

**公開ページ:** https://hirofumikanda.github.io/cmb-map-viewer/

![Planck 2018 SMICAをモルワイデ図法で表示した画面](docs/screenshot.png)

## 機能

- Planck 2018 SMICAとWMAP 9年ILCの切り替え
- 温度と偏光(Stokes Q / U)の切り替え(偏光はPlanckのみ)
- モルワイデ図法(既定)と正距円筒図法の切り替え
- 配色と表示範囲(温度は±50〜±1000μK、偏光は±1〜±100μK)の変更
- カーソル位置の銀経・銀緯・値の表示
- 主な天体の名前の表示
- 経緯線(銀河座標)と、信頼度の低い領域のマスク表示(Planckのみ)

URLの `?map=planck|wmap`、`?field=t|q|u`、`?proj=mollweide|equirectangular` で、最初の表示を指定できます。

### 見るときの注意

- 天球を内側から見る慣例に従い、銀経は左向きに増加します。
- 暗く表示される領域は前景放射の影響が強く、実際のCMBとは限りません。
- 偏光の細かい模様の多くは観測の雑音です。そのため、元データの半分の解像度(Nside 1024)に落としてからタイルにしています。
- 偏光の角度は銀河座標を基準とするHEALPix(COSMO)の規約です。IAUの規約とはUの符号が逆です。Q/Uは経線の向きを基準にした量なので、極のごく近くでは補間や平均の値が正確ではありません。
- 表示する値は周囲の画素から補間した値で、縮小表示では広い範囲の平均になります。研究には元データを使ってください。

## 仕組み

```
HEALPix FITS → pipeline/(Python)→ 数値タイル(PNG)→ viewer/(OpenLayers + WebGL)
```

タイルには色ではなく温度を記録し、ブラウザで着色します。形式は `pipeline/tile.py` の冒頭に書いてあります。

## 動かし方

Python 3.12以上とNode.js 22が必要です(Python 3.14で動作確認)。タイルは、リポジトリの `main` ブランチには含まれません。

```sh
python3 -m venv .venv
.venv/bin/pip install -r pipeline/requirements.txt

# 元データの取得(WMAP 約25MB、Planck 約2GB)。中断しても再実行で再開できる
.venv/bin/python pipeline/download.py wmap
.venv/bin/python pipeline/download.py planck

# タイルの生成(合計 約770MB)
.venv/bin/python pipeline/tile.py wmap
.venv/bin/python pipeline/tile.py planck
.venv/bin/python pipeline/tile.py planck-q
.venv/bin/python pipeline/tile.py planck-u

cd viewer
npm install
npm run dev
```

テストは `.venv/bin/pytest pipeline` で実行します。生成済みのタイルがあれば、全画素を元データと照合します。

天体の一覧(`viewer/src/objects.json`)は `pipeline/objects.py` で作り直せます。

`scripts/deploy.sh` で、GitHub Pages(`gh-pages` ブランチ)に公開します。

## コードのライセンス

ソースコードは[MITライセンス](LICENSE)です。元データ、タイル、`docs/` の画像には適用されません。これらは次の条件に従います。

## データの出典と利用条件

### Planck 2018 SMICA

Credit: ESA, Planck Collaboration

- [CC BY-NC 3.0 IGO](https://creativecommons.org/licenses/by-nc/3.0/igo/) で提供されています。**公開ページのPlanckのタイルと上の画像にも同じ条件が適用され、商用利用にはESAの許可が必要です**([利用条件](https://www.cosmos.esa.int/web/esdc/terms-and-conditions))。
- 改変内容: 温度・偏光と信頼度マスクを取り出し、補間・量子化してタイルにし、着色しています。
- Based on observations obtained with Planck (http://www.esa.int/Planck), an ESA science mission with instruments and contributions directly funded by ESA Member States, NASA, and Canada.
- This research has made use of the NASA/IPAC Infrared Science Archive, which is funded by the National Aeronautics and Space Administration and operated by the California Institute of Technology.

### WMAP 9-year ILC

Credit: NASA/WMAP Science Team

- We acknowledge the use of the Legacy Archive for Microwave Background Data Analysis (LAMBDA), part of the High Energy Astrophysics Science Archive Center (HEASARC). HEASARC/LAMBDA is a service of the Astrophysics Science Division at the NASA Goddard Space Flight Center.
- 改変内容: 温度を補間・量子化してタイルにし、着色しています。

### 天体の座標

This research has made use of the NASA/IPAC Extragalactic Database (NED), which is funded by the National Aeronautics and Space Administration and operated by the California Institute of Technology.

このビューワは、ESAやNASAの公式なものではなく、両機関の承認を受けたものでもありません。

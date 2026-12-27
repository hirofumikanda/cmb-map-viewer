import 'ol/ol.css';
import './style.css';
import OlMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import View from 'ol/View';
import { defaults as defaultControls } from 'ol/control/defaults';
import type WebGLTileLayer from 'ol/layer/WebGLTile';
import { COLORMAPS } from './colormaps';
import { createGraticule, createOutline } from './graticule';
import {
  fromGalactic,
  insideSky,
  mollweide,
  PROJECTIONS,
  toGalactic,
  xToLongitude,
  type ProjectionId,
} from './projection';
import { createCmbLayer, createStyle, loadMeta, type Display, type TileMeta, type TileSet } from './tiles';

// 配布元が指定する出典表記。Planckのデータはライセンス上、改変の明示も必要
const SOURCES = [
  {
    id: 'planck',
    credit:
      'Credit: <a href="https://www.esa.int/Planck">ESA, Planck Collaboration</a> ' +
      '(<a href="https://creativecommons.org/licenses/by-nc/3.0/igo/">CC BY-NC 3.0 IGO</a>、タイル化して着色)',
  },
  {
    id: 'wmap',
    credit:
      'Credit: <a href="https://lambda.gsfc.nasa.gov/product/wmap/">NASA/WMAP Science Team, LAMBDA</a>(タイル化して着色)',
  },
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const signed = (v: number, digits = 0) =>
  `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(digits)}`;

function showError(err: unknown, text: string) {
  console.error(err);
  $('message').textContent = text;
  $('message').hidden = false;
}

async function main() {
  const loaded = await Promise.allSettled(
    SOURCES.map(async (s) => {
      const baseUrl = `${import.meta.env.BASE_URL}tiles/${s.id}`;
      const load = async (url: string, projection: ProjectionId): Promise<TileSet> => ({
        baseUrl: url,
        projection,
        meta: await loadMeta(url),
      });
      const equirectangular = await load(baseUrl, 'equirectangular');
      // 専用タイルがなければ、正距円筒のタイルをOpenLayersで再投影する(拡大時は遅い)
      const mollweide = await load(`${baseUrl}-mollweide`, 'mollweide').catch((err) => {
        console.warn(err);
        return equirectangular;
      });
      return { ...s, meta: equirectangular.meta, tiles: { equirectangular, mollweide } };
    }),
  );
  // 生成済みの地図だけを選べるようにする
  const available = loaded.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!available.length) throw (loaded[0] as PromiseRejectedResult).reason;

  const sourceEl = $<HTMLSelectElement>('source');
  const projectionEl = $<HTMLSelectElement>('projection');
  const colormapEl = $<HTMLSelectElement>('colormap');
  const rangeEl = $<HTMLInputElement>('range');
  const maskEl = $<HTMLInputElement>('mask');
  const gridEl = $<HTMLInputElement>('grid');
  sourceEl.append(...available.map((s) => new Option(s.meta.title, s.id)));
  colormapEl.append(...Object.entries(COLORMAPS).map(([id, c]) => new Option(c.label, id)));
  projectionEl.append(...Object.entries(PROJECTIONS).map(([id, p]) => new Option(p.label, id)));
  const params = new URLSearchParams(location.search);
  const requested = params.get('map');
  if (available.some((s) => s.id === requested)) sourceEl.value = requested!;
  const proj = params.get('proj') ?? '';
  if (Object.hasOwn(PROJECTIONS, proj)) projectionEl.value = proj;

  const res0 = 180 / available[0].meta.tileSize;
  const maxZoom = Math.max(...available.map((s) => s.meta.maxZoom));
  const outline = createOutline();
  outline.setZIndex(1);
  const graticule = createGraticule();
  graticule.setZIndex(2);
  const map = new OlMap({
    target: 'map',
    layers: [outline, graticule],
    // 出典は折りたたまず、常に表示する
    controls: defaultControls({ attributionOptions: { collapsible: false } }),
  });

  /** 図法を切り替える。拡大中なら同じ場所を同じ縮尺で表示し、全天表示なら全体を収める */
  function updateProjection() {
    const id = projectionEl.value as ProjectionId;
    const { projection } = PROJECTIONS[id];
    const old = map.getView();
    const oldCenter = old.getCenter();
    const oldResolution = old.getResolution();
    const minResolution = res0 / 2 ** (maxZoom + 3);
    const view =
      projection === mollweide
        ? new View({
            projection,
            center: [0, 0],
            resolution: 1,
            maxResolution: 1.5,
            minResolution,
            extent: projection.getExtent(),
            constrainOnlyCenter: true,
            enableRotation: false,
          })
        : new View({
            projection,
            center: [0, 0],
            resolution: 360 / window.innerWidth,
            maxResolution: res0,
            minResolution,
            // 左右は無限に回り込み、上下は極で止める
            extent: [-Infinity, -90, Infinity, 90],
            multiWorld: true,
            enableRotation: false,
          });
    map.setView(view);
    if (oldCenter && oldResolution && oldResolution < 0.15) {
      const [x, y] = toGalactic(oldCenter, old.getProjection());
      view.setResolution(oldResolution);
      const l = xToLongitude(x);
      view.setCenter(fromGalactic([l > 180 ? 360 - l : -l, y], projection));
    } else if (projection === mollweide) {
      // 操作パネルと重ならないように、広い画面では左側、狭い画面では下側に収める
      const padding =
        window.innerWidth > 800 ? [20, 270, 20, 40] : [$('panel').offsetHeight + 20, 10, 20, 10];
      view.fit(projection.getExtent(), { padding });
    }
    setParam('proj', id);
    $('readout').hidden = true;
  }

  function setParam(key: string, value: string) {
    const url = new URL(location.href);
    url.searchParams.set(key, value);
    history.replaceState(null, '', url);
  }

  let layer: WebGLTileLayer;
  let meta: TileMeta;
  const display = (): Display => ({
    colormap: colormapEl.value,
    range: rangeEl.valueAsNumber,
    mask: maskEl.checked,
  });

  function updateSource() {
    const s = available.find((a) => a.id === sourceEl.value)!;
    if (layer) {
      map.removeLayer(layer);
      layer.dispose();
    }
    meta = s.meta;
    layer = createCmbLayer(s.tiles[projectionEl.value as ProjectionId], display());
    layer.getSource()!.setAttributions(s.credit);
    map.addLayer(layer);
    maskEl.disabled = !meta.hasMask;
    maskEl.parentElement!.title = meta.hasMask ? '' : 'この地図にはマスクがありません';
    setParam('map', s.id);
    $('readout').hidden = true;
  }

  function updateLegend() {
    const { colormap, range } = display();
    const [lo, , hi] = $('legend-labels').children;
    lo.textContent = signed(-range);
    hi.textContent = `${signed(range)} μK`;
    $('range-value').textContent = `±${range} μK`;
    $('legend-bar').style.background =
      `linear-gradient(to right, ${COLORMAPS[colormap].colors.join(',')})`;
    $('legend').setAttribute('aria-label', `凡例: 左端が−${range}μK、右端が+${range}μK`);
  }

  function updateReadout(e: MapBrowserEvent) {
    if (e.dragging) return;
    const projection = map.getView().getProjection();
    const el = $('readout');
    el.hidden = !insideSky(e.coordinate, projection);
    if (el.hidden) return;
    const [x, y] = toGalactic(e.coordinate, projection);
    const data = layer.getData(e.pixel) as Float32Array | null;
    let value = '—';
    if (data && data[1] >= 0) {
      value = `${signed(data[0], 1)} μK`;
      if (meta.hasMask && data[1] < 0.5) value += '(信頼度低)';
    }
    const l = (Number(xToLongitude(x).toFixed(2)) % 360).toFixed(2); // 360.00°を0.00°にする
    el.textContent = `銀経 ${l}° 銀緯 ${signed(y, 2)}° 温度 ${value}`;
  }

  sourceEl.addEventListener('change', updateSource);
  projectionEl.addEventListener('change', () => {
    updateProjection();
    updateSource();
  });
  colormapEl.addEventListener('change', () => {
    layer.setStyle(createStyle(display()));
    updateLegend();
  });
  rangeEl.addEventListener('input', () => {
    layer.updateStyleVariables({ range: display().range });
    updateLegend();
  });
  maskEl.addEventListener('change', () => {
    layer.updateStyleVariables({ mask: maskEl.checked ? 1 : 0 });
  });
  gridEl.addEventListener('change', () => graticule.setVisible(gridEl.checked));
  $('panel').addEventListener('submit', (e) => e.preventDefault());
  map.on('pointermove', updateReadout);
  map.on('click', updateReadout);
  // 動かすとカーソル位置の値が変わるので、次に読み取るまで隠す
  map.on('movestart', () => ($('readout').hidden = true));
  $('map').addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') $('readout').hidden = true;
  });

  // ブラウザが復元したフォームの値に合わせて初期化する
  $('panel').hidden = false;
  updateLegend();
  updateProjection();
  updateSource();
  graticule.setVisible(gridEl.checked);
  if (import.meta.env.DEV) Object.assign(window, { map });
}

main().catch((err) =>
  showError(err, '地図を読み込めませんでした。タイルが生成済みか確認してください。'),
);

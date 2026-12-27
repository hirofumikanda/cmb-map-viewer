import 'ol/ol.css';
import './style.css';
import OlMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import View from 'ol/View';
import { defaults as defaultControls } from 'ol/control/defaults';
import type WebGLTileLayer from 'ol/layer/WebGLTile';
import { COLORMAPS } from './colormaps';
import { createGraticule, createOutline } from './graticule';
import { createObjectLabels } from './objects';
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
const SOURCES: { id: string; polarization: ('q' | 'u')[]; credit: string }[] = [
  {
    id: 'planck',
    polarization: ['q', 'u'],
    credit:
      'Credit: <a href="https://www.esa.int/Planck">ESA, Planck Collaboration</a> ' +
      '(<a href="https://creativecommons.org/licenses/by-nc/3.0/igo/">CC BY-NC 3.0 IGO</a>、タイル化して着色)',
  },
  {
    id: 'wmap',
    polarization: [],
    credit:
      'Credit: <a href="https://lambda.gsfc.nasa.gov/product/wmap/">NASA/WMAP Science Team, LAMBDA</a>(タイル化して着色)',
  },
];

/** 表示する量。タイルの置き場所は {地図のid}{suffix} */
const FIELDS = {
  t: { label: '温度', suffix: '', range: { min: 50, max: 1000, step: 10, value: 300 } },
  q: { label: '偏光 Q', suffix: '-q', range: { min: 1, max: 100, step: 1, value: 10 } },
  u: { label: '偏光 U', suffix: '-u', range: { min: 1, max: 100, step: 1, value: 10 } },
};
type FieldId = keyof typeof FIELDS;
type FieldTiles = Record<ProjectionId, TileSet>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const signed = (v: number, digits = 0) =>
  `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(digits)}`;

function showError(err: unknown, text: string) {
  console.error(err);
  $('message').textContent = text;
  $('message').hidden = false;
}

async function loadField(id: string): Promise<FieldTiles> {
  const load = async (url: string, projection: ProjectionId): Promise<TileSet> => ({
    baseUrl: url,
    projection,
    meta: await loadMeta(url),
  });
  const baseUrl = `${import.meta.env.BASE_URL}tiles/${id}`;
  const equirectangular = await load(baseUrl, 'equirectangular');
  // 専用タイルがなければ、正距円筒のタイルをOpenLayersで再投影する(拡大時は遅い)
  const mollweide = await load(`${baseUrl}-mollweide`, 'mollweide').catch((err) => {
    console.warn(err);
    return equirectangular;
  });
  return { equirectangular, mollweide };
}

async function main() {
  const loaded = await Promise.allSettled(
    SOURCES.map(async (s) => {
      const fields: Partial<Record<FieldId, FieldTiles>> = { t: await loadField(s.id) };
      await Promise.all(
        s.polarization.map(async (f) => {
          fields[f] = await loadField(s.id + FIELDS[f].suffix).catch((err) => {
            console.warn(err);
            return undefined;
          });
        }),
      );
      return { ...s, meta: fields.t!.equirectangular.meta, fields };
    }),
  );
  // 生成済みの地図だけを選べるようにする
  const available = loaded.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!available.length) throw (loaded[0] as PromiseRejectedResult).reason;

  const sourceEl = $<HTMLSelectElement>('source');
  const fieldEl = $<HTMLSelectElement>('field');
  const projectionEl = $<HTMLSelectElement>('projection');
  const colormapEl = $<HTMLSelectElement>('colormap');
  const rangeEl = $<HTMLInputElement>('range');
  const maskEl = $<HTMLInputElement>('mask');
  const gridEl = $<HTMLInputElement>('grid');
  const namesEl = $<HTMLInputElement>('names');
  sourceEl.append(...available.map((s) => new Option(s.meta.title, s.id)));
  fieldEl.append(...Object.entries(FIELDS).map(([id, f]) => new Option(f.label, id)));
  colormapEl.append(...Object.entries(COLORMAPS).map(([id, c]) => new Option(c.label, id)));
  projectionEl.append(...Object.entries(PROJECTIONS).map(([id, p]) => new Option(p.label, id)));
  const params = new URLSearchParams(location.search);
  const requested = params.get('map');
  if (available.some((s) => s.id === requested)) sourceEl.value = requested!;
  const field = params.get('field') ?? '';
  if (Object.hasOwn(FIELDS, field)) fieldEl.value = field;
  const proj = params.get('proj') ?? '';
  if (Object.hasOwn(PROJECTIONS, proj)) projectionEl.value = proj;

  const res0 = 180 / available[0].meta.tileSize;
  const maxZoom = Math.max(...available.map((s) => s.meta.maxZoom));
  const outline = createOutline();
  outline.setZIndex(1);
  const graticule = createGraticule();
  graticule.setZIndex(2);
  const names = createObjectLabels();
  names.setZIndex(3);
  const map = new OlMap({
    target: 'map',
    layers: [outline, graticule, names],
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

  // 表示範囲は、量ごとに最後の値を覚えておく
  const ranges = Object.fromEntries(
    Object.entries(FIELDS).map(([id, f]) => [id, f.range.value]),
  ) as Record<FieldId, number>;

  function updateSource() {
    const s = available.find((a) => a.id === sourceEl.value)!;
    // 選んだ地図にない量は選べないようにし、選択中なら温度に戻す
    for (const o of fieldEl.options) o.disabled = !s.fields[o.value as FieldId];
    if (!s.fields[fieldEl.value as FieldId]) fieldEl.value = 't';
    const fieldId = fieldEl.value as FieldId;
    const { min, max, step } = FIELDS[fieldId].range;
    Object.assign(rangeEl, { min, max, step, value: ranges[fieldId] });
    $('field-note').hidden = fieldId === 't';
    const tiles = s.fields[fieldId]![projectionEl.value as ProjectionId];
    if (layer) {
      map.removeLayer(layer);
      layer.dispose();
    }
    meta = tiles.meta;
    layer = createCmbLayer(tiles, display());
    layer.getSource()!.setAttributions(s.credit);
    map.addLayer(layer);
    maskEl.disabled = !meta.hasMask;
    maskEl.parentElement!.title = meta.hasMask ? '' : 'この地図にはマスクがありません';
    setParam('map', s.id);
    setParam('field', fieldId);
    updateLegend();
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
    el.textContent = `銀経 ${l}° 銀緯 ${signed(y, 2)}° ${FIELDS[fieldEl.value as FieldId].label} ${value}`;
  }

  sourceEl.addEventListener('change', updateSource);
  fieldEl.addEventListener('change', updateSource);
  projectionEl.addEventListener('change', () => {
    updateProjection();
    updateSource();
  });
  colormapEl.addEventListener('change', () => {
    layer.setStyle(createStyle(display()));
    updateLegend();
  });
  rangeEl.addEventListener('input', () => {
    ranges[fieldEl.value as FieldId] = rangeEl.valueAsNumber;
    layer.updateStyleVariables({ range: display().range });
    updateLegend();
  });
  maskEl.addEventListener('change', () => {
    layer.updateStyleVariables({ mask: maskEl.checked ? 1 : 0 });
  });
  gridEl.addEventListener('change', () => graticule.setVisible(gridEl.checked));
  namesEl.addEventListener('change', () => names.setVisible(namesEl.checked));
  // 開閉でパネルの大きさが変わるので、天体名の位置を決め直す
  $('settings').addEventListener('toggle', () => map.render());
  $('panel').addEventListener('submit', (e) => e.preventDefault());
  map.on('pointermove', updateReadout);
  map.on('click', updateReadout);
  // 動かすとカーソル位置の値が変わるので、次に読み取るまで隠す
  map.on('movestart', () => ($('readout').hidden = true));
  $('map').addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') $('readout').hidden = true;
  });

  // ブラウザが復元したフォームの値に合わせて初期化する
  // 狭い画面では地図が隠れるので、設定を折りたたんでおく
  $<HTMLDetailsElement>('settings').open = window.innerWidth > 800;
  $('panel').hidden = false;
  updateProjection();
  updateSource();
  graticule.setVisible(gridEl.checked);
  names.setVisible(namesEl.checked);
  if (import.meta.env.DEV) Object.assign(window, { map });
}

main().catch((err) =>
  showError(err, '地図を読み込めませんでした。タイルが生成済みか確認してください。'),
);

import 'ol/ol.css';
import './style.css';
import OlMap from 'ol/Map';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import View from 'ol/View';
import type WebGLTileLayer from 'ol/layer/WebGLTile';
import { COLORMAPS } from './colormaps';
import { createGraticule } from './graticule';
import { galactic, xToLongitude } from './projection';
import { createCmbLayer, createStyle, loadMeta, type Display, type TileMeta } from './tiles';

const SOURCES = [
  { id: 'planck', credit: '<a href="https://irsa.ipac.caltech.edu/Missions/planck.html">ESA/Planck Collaboration</a>' },
  { id: 'wmap', credit: '<a href="https://lambda.gsfc.nasa.gov/product/wmap/">NASA/WMAP Science Team</a>' },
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
      return { ...s, baseUrl, meta: await loadMeta(baseUrl) };
    }),
  );
  // 生成済みの地図だけを選べるようにする
  const available = loaded.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!available.length) throw (loaded[0] as PromiseRejectedResult).reason;

  const sourceEl = $<HTMLSelectElement>('source');
  const colormapEl = $<HTMLSelectElement>('colormap');
  const rangeEl = $<HTMLInputElement>('range');
  const maskEl = $<HTMLInputElement>('mask');
  const gridEl = $<HTMLInputElement>('grid');
  sourceEl.append(...available.map((s) => new Option(s.meta.title, s.id)));
  colormapEl.append(...Object.entries(COLORMAPS).map(([id, c]) => new Option(c.label, id)));
  const requested = new URLSearchParams(location.search).get('map');
  if (available.some((s) => s.id === requested)) sourceEl.value = requested!;

  const res0 = 180 / available[0].meta.tileSize;
  const maxZoom = Math.max(...available.map((s) => s.meta.maxZoom));
  const graticule = createGraticule();
  graticule.setZIndex(1);
  const map = new OlMap({
    target: 'map',
    layers: [graticule],
    view: new View({
      projection: galactic,
      center: [0, 0],
      resolution: 360 / window.innerWidth,
      maxResolution: res0,
      minResolution: res0 / 2 ** (maxZoom + 3),
      // 左右は無限に回り込み、上下は極で止める
      extent: [-Infinity, -90, Infinity, 90],
      multiWorld: true,
      enableRotation: false,
    }),
  });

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
    layer = createCmbLayer(s.baseUrl, meta, display());
    layer.getSource()!.setAttributions(s.credit);
    map.addLayer(layer);
    maskEl.disabled = !meta.hasMask;
    maskEl.parentElement!.title = meta.hasMask ? '' : 'この地図にはマスクがありません';
    const url = new URL(location.href);
    url.searchParams.set('map', s.id);
    history.replaceState(null, '', url);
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
    const [x, y] = e.coordinate;
    const data = layer.getData(e.pixel) as Float32Array | null;
    const el = $('readout');
    el.hidden = Math.abs(y) > 90;
    let value = '—';
    if (data && data[1] >= 0) {
      value = `${signed(data[0], 1)} μK`;
      if (meta.hasMask && data[1] < 0.5) value += '(信頼度低)';
    }
    const l = (Number(xToLongitude(x).toFixed(2)) % 360).toFixed(2); // 360.00°を0.00°にする
    el.textContent = `銀経 ${l}° 銀緯 ${signed(y, 2)}° 温度 ${value}`;
  }

  sourceEl.addEventListener('change', updateSource);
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
  $('map').addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') $('readout').hidden = true;
  });

  // ブラウザが復元したフォームの値に合わせて初期化する
  updateSource();
  updateLegend();
  graticule.setVisible(gridEl.checked);
  $('panel').hidden = false;
  if (import.meta.env.DEV) Object.assign(window, { map });
}

main().catch((err) =>
  showError(err, '地図を読み込めませんでした。タイルが生成済みか確認してください。'),
);

import { decode } from 'fast-png';
import WebGLTileLayer, { type Style } from 'ol/layer/WebGLTile';
import DataTileSource from 'ol/source/DataTile';
import TileGrid from 'ol/tilegrid/TileGrid';
import { COLORMAPS, dim } from './colormaps';
import { galactic } from './projection';

export interface TileMeta {
  id: string;
  title: string;
  extent: [number, number, number, number];
  tileSize: number;
  /** タイル周囲の余白(px)。境界をまたぐ補間に使う */
  gutter: number;
  maxZoom: number;
  offset: number;
  scale: number;
  hasMask: boolean;
}

export async function loadMeta(baseUrl: string): Promise<TileMeta> {
  const res = await fetch(`${baseUrl}/metadata.json`);
  if (!res.ok) throw new Error(`${baseUrl}/metadata.json: HTTP ${res.status}`);
  return res.json();
}

const MISSING = -10;

/**
 * タイルPNGを [μK, 信頼度0〜1(欠損は負)] のFloat32配列に復元する。
 * Canvas経由の読み出しはブラウザの指紋対策で値が変わることがあるため、PNGを直接デコードする。
 */
export function decodeTile(png: ArrayBuffer, meta: TileMeta): Float32Array {
  const { data, channels, width, height } = decode(png);
  const out = new Float32Array(width * height * 2);
  for (let i = 0, o = 0; o < out.length; i += channels, o += 2) {
    if (data[i + 2] > 0) {
      out[o] = meta.offset + meta.scale * (data[i] * 256 + data[i + 1]);
      out[o + 1] = (data[i + 2] - 1) / 254;
    } else {
      out[o + 1] = MISSING;
    }
  }
  return out;
}

export interface Display {
  colormap: string;
  /** 表示範囲 ±μK */
  range: number;
  mask: boolean;
}

/** 範囲とマスクはシェーダー変数なので、配色を変えるときだけ作り直せばよい */
export function createStyle({ colormap, range, mask }: Display): Style {
  const { colors } = COLORMAPS[colormap];
  const ramp = (f: (c: string) => string) => [
    'interpolate',
    ['linear'],
    ['/', ['band', 1], ['var', 'range']],
    ...colors.flatMap((c, i) => [-1 + (2 * i) / (colors.length - 1), f(c)]),
  ];
  return {
    variables: { range, mask: mask ? 1 : 0 },
    color: [
      'case',
      ['<', ['band', 2], -0.01],
      ['color', 0, 0, 0, 0],
      ['<', ['band', 2], ['*', 0.5, ['var', 'mask']]],
      ramp(dim),
      ramp((c) => c),
    ],
  };
}

export function createCmbLayer(baseUrl: string, meta: TileMeta, display: Display) {
  const [minX, , maxX, maxY] = meta.extent;
  const res0 = (maxX - minX) / (2 * meta.tileSize);

  return new WebGLTileLayer({
    source: new DataTileSource({
      projection: galactic,
      tileGrid: new TileGrid({
        extent: meta.extent,
        origin: [minX, maxY],
        tileSize: meta.tileSize,
        resolutions: Array.from({ length: meta.maxZoom + 1 }, (_, z) => res0 / 2 ** z),
      }),
      bandCount: 2,
      gutter: meta.gutter,
      interpolate: true,
      wrapX: true,
      loader: async (z, x, y, { signal }) => {
        const res = await fetch(`${baseUrl}/${z}/${x}/${y}.png`, { signal });
        if (!res.ok) throw new Error(`tile ${z}/${x}/${y}: HTTP ${res.status}`);
        return decodeTile(await res.arrayBuffer(), meta);
      },
    }),
    style: createStyle(display),
  });
}

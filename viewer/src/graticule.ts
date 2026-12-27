import type { FrameState } from 'ol/Map';
import Layer from 'ol/layer/Layer';
import { fromGalactic, mollweide, toGalactic, xToLongitude } from './projection';

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 45, 90];
const MIN_SPACING = 90; // px
const BACKGROUND = '#14161a';

const format = (v: number) => `${Number(v.toFixed(1)).toString().replace('-', '−')}°`;

/** (lo, hi)に入るstepの倍数 */
function multiples(lo: number, hi: number, step: number): number[] {
  const first = Math.ceil(lo / step);
  const count = Math.floor(hi / step) - first + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, i) => (first + i) * step);
}

type Label = (text: string, x: number, y: number, align: CanvasTextAlign) => void;

/** 楕円の外側を背景色で塗り、輪郭を滑らかにするレイヤー。モルワイデ図法でだけ描く */
export function createOutline() {
  return canvasLayer((ctx, frame) => {
    if (frame.viewState.projection !== mollweide) return;
    const { w, h, px, py } = screen(frame);
    const [, , a, b] = mollweide.getExtent();
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.ellipse(px(0), py(0), px(a) - px(0), py(0) - py(b), 0, 0, 2 * Math.PI);
    ctx.fillStyle = BACKGROUND;
    ctx.fill('evenodd');
  });
}

/** 表示範囲だけに経緯線を描くレイヤー。ラベルはなるべく画面の端に置く */
export function createGraticule() {
  return canvasLayer((ctx, frame) => {
    const label: Label = (text, x, y, align) => {
      ctx.textAlign = align;
      ctx.strokeText(text, x, y);
      ctx.fillText(text, x, y);
    };
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#111';
    if (frame.viewState.projection === mollweide) drawMollweide(ctx, frame, label);
    else drawEquirectangular(ctx, frame, label);
  });
}

export function canvasLayer(draw: (ctx: CanvasRenderingContext2D, frame: FrameState) => void) {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
  return new Layer({
    render(frame) {
      const { size, pixelRatio } = frame;
      canvas.width = Math.round(size[0] * pixelRatio);
      canvas.height = Math.round(size[1] * pixelRatio);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(pixelRatio, pixelRatio);
      draw(ctx, frame);
      return canvas;
    },
  });
}

export function screen({ size: [w, h], viewState: { center, resolution } }: FrameState) {
  return {
    w,
    h,
    resolution,
    px: (x: number) => w / 2 + (x - center[0]) / resolution,
    py: (y: number) => h / 2 - (y - center[1]) / resolution,
    left: center[0] - (w / 2) * resolution,
    right: center[0] + (w / 2) * resolution,
    bottom: center[1] - (h / 2) * resolution,
    top: center[1] + (h / 2) * resolution,
  };
}

function strokeLines(ctx: CanvasRenderingContext2D) {
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgb(0 0 0 / 35%)';
  ctx.stroke();
  // 以降はラベルの縁取り
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgb(255 255 255 / 85%)';
}

// 左上のズームボタンと下端の値表示を避ける
const labelRowVisible = (y: number, h: number) => y > 75 && y < h - 50;

function drawEquirectangular(ctx: CanvasRenderingContext2D, frame: FrameState, label: Label) {
  const { w, h, resolution, px, py, left, right, bottom, top } = screen(frame);
  const step = STEPS.find((s) => s / resolution >= MIN_SPACING) ?? 90;
  const xs = multiples(left, right, step);
  const ys = multiples(bottom, top, step).filter((y) => Math.abs(y) < 90 - 1e-9);
  const y0 = Math.max(py(90), 0);
  const y1 = Math.min(py(-90), h);

  ctx.beginPath();
  for (const x of xs) {
    ctx.moveTo(px(x), y0);
    ctx.lineTo(px(x), y1);
  }
  for (const y of ys) {
    ctx.moveTo(0, py(y));
    ctx.lineTo(w, py(y));
  }
  strokeLines(ctx);

  for (const x of xs) {
    if (px(x) > 50 && px(x) < w - 20) label(format(xToLongitude(x)), px(x), y0 + 16, 'center');
  }
  for (const y of ys) {
    if (labelRowVisible(py(y), h)) label(format(y), 6, py(y) - 4, 'left');
  }
}

function drawMollweide(ctx: CanvasRenderingContext2D, frame: FrameState, label: Label) {
  const { w, h, resolution, px, py, left, right, bottom, top } = screen(frame);
  const [, , a, b] = mollweide.getExtent();
  const lo = Math.max(bottom, -b);
  const hi = Math.min(top, b);
  if (lo >= hi) return;

  // 画面内で最も横に広い緯度(赤道に最も近い高さ)を基準に、経線の間隔を決める
  const widest = Math.min(hi, Math.max(lo, 0));
  const halfWidth = (y: number) => a * Math.sqrt(Math.max(0, 1 - (y / b) ** 2));
  const lonStep =
    STEPS.find((s) => ((s / 180) * halfWidth(widest)) / resolution >= MIN_SPACING) ?? 90;
  const latStep = STEPS.find((s) => s / resolution >= MIN_SPACING) ?? 90;

  // 画面の四隅と最も広い高さから、見えている経度の範囲を求める
  const lons = [lo, hi, widest].flatMap((y) => [left, right].map((x) => toGalactic([x, y], mollweide)[0]));
  const xs = multiples(Math.min(...lons), Math.max(...lons), lonStep).filter((x) => Math.abs(x) < 180);
  const latLo = toGalactic([0, lo], mollweide)[1];
  const latHi = toGalactic([0, hi], mollweide)[1];
  const ys = multiples(latLo, latHi, latStep).filter((y) => Math.abs(y) < 90 - 1e-9);

  ctx.beginPath();
  const n = 64;
  for (const x of xs) {
    for (let i = 0; i <= n; i++) {
      const y = lo + ((hi - lo) * i) / n;
      ctx[i ? 'lineTo' : 'moveTo'](px((x / 180) * halfWidth(y)), py(y));
    }
  }
  const rows = ys.map((lat) => {
    const y = fromGalactic([0, lat], mollweide)[1];
    return { lat, y, from: Math.max(px(-halfWidth(y)), 0), to: Math.min(px(halfWidth(y)), w) };
  });
  for (const { y, from, to } of rows) {
    if (from >= to) continue;
    ctx.moveTo(from, py(y));
    ctx.lineTo(to, py(y));
  }
  strokeLines(ctx);

  // 経度は赤道上に、赤道が画面外なら画面の上端か下端寄りに置く
  const labelY = Math.min(h - 56, Math.max(20, py(0) - 4));
  const mapY = Math.min(b, Math.max(-b, top - labelY * resolution));
  for (const x of xs) {
    const sx = px((x / 180) * halfWidth(mapY));
    if (sx > 50 && sx < w - 20) label(format(xToLongitude(x)), sx, labelY, 'center');
  }
  for (const { lat, y, from, to } of rows) {
    if (lat !== 0 && from < to && labelRowVisible(py(y), h)) label(format(lat), from + 6, py(y) - 4, 'left');
  }
}

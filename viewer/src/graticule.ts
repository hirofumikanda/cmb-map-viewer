import Layer from 'ol/layer/Layer';
import { xToLongitude } from './projection';

const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 45, 90];
const MIN_SPACING = 90; // px

const format = (v: number) => `${Number(v.toFixed(1)).toString().replace('-', '−')}°`;

/** 表示範囲だけに経緯線を描くレイヤー。ラベルは常に画面の端に置く */
export function createGraticule() {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';

  return new Layer({
    render({ size: [w, h], pixelRatio, viewState }) {
      const { center, resolution } = viewState;
      canvas.width = Math.round(w * pixelRatio);
      canvas.height = Math.round(h * pixelRatio);
      const ctx = canvas.getContext('2d')!;
      ctx.scale(pixelRatio, pixelRatio);

      const step = STEPS.find((s) => s / resolution >= MIN_SPACING) ?? 90;
      const px = (x: number) => w / 2 + (x - center[0]) / resolution;
      const py = (y: number) => h / 2 - (y - center[1]) / resolution;
      const range = (c: number, half: number) => {
        const first = Math.ceil((c - half) / step);
        const count = Math.floor((c + half) / step) - first + 1;
        return Array.from({ length: Math.max(count, 0) }, (_, i) => (first + i) * step);
      };
      const xs = range(center[0], (w / 2) * resolution);
      const ys = range(center[1], (h / 2) * resolution).filter((y) => Math.abs(y) < 90 - 1e-9);
      const top = Math.max(py(90), 0);
      const bottom = Math.min(py(-90), h);

      ctx.beginPath();
      for (const x of xs) {
        ctx.moveTo(px(x), top);
        ctx.lineTo(px(x), bottom);
      }
      for (const y of ys) {
        ctx.moveTo(0, py(y));
        ctx.lineTo(w, py(y));
      }
      ctx.strokeStyle = 'rgb(0 0 0 / 35%)';
      ctx.stroke();

      ctx.font = '12px system-ui, sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgb(255 255 255 / 85%)';
      ctx.fillStyle = '#111';
      const label = (text: string, x: number, y: number) => {
        ctx.strokeText(text, x, y);
        ctx.fillText(text, x, y);
      };
      ctx.textAlign = 'center';
      for (const x of xs) {
        if (px(x) > 50 && px(x) < w - 20) label(format(xToLongitude(x)), px(x), top + 16);
      }
      ctx.textAlign = 'left';
      for (const y of ys) {
        // 左上のズームボタンと下端の値表示を避ける
        if (py(y) > 75 && py(y) < h - 50) label(format(y), 6, py(y) - 4);
      }
      return canvas;
    },
  });
}

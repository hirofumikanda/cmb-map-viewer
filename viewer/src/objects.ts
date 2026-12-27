import { canvasLayer, screen } from './graticule';
import objects from './objects.json';
import { fromGalactic, mollweide } from './projection';

/** 天体の位置と名前を描くレイヤー。重なる場合は、objects.jsonで上にあるものを優先する */
export function createObjectLabels() {
  return canvasLayer((ctx, frame) => {
    const { projection } = frame.viewState;
    const { w, h, px, py, left, right } = screen(frame);
    const panel = document.getElementById('panel')!.getBoundingClientRect();
    const placed: [number, number, number, number][] = [];
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    for (const { name, l, b } of objects) {
      const [x, y] = fromGalactic([l > 180 ? 360 - l : -l, b], projection);
      // 正距円筒は左右に回り込むので、見えている周回のすべてに描く
      const first = projection === mollweide ? 0 : Math.ceil((left - x) / 360);
      const last = projection === mollweide ? 0 : Math.floor((right - x) / 360);
      for (let k = first; k <= last; k++) {
        const sx = px(x + 360 * k);
        const sy = py(y);
        if (sx < 0 || sx > w || sy < 0 || sy > h) continue;
        const besidePanel = sy > panel.top - 9 && sy < panel.bottom + 9;
        if (besidePanel && sx > panel.left - 4) continue; // パネルの下に隠れている
        const width = ctx.measureText(name).width;
        // 右端やパネルにかかるときは左側に書く
        const flip = sx + width + 14 > (besidePanel ? panel.left : w);
        const x0 = flip ? sx - width - 12 : sx - 6;
        const box: (typeof placed)[number] = [x0, sy - 9, x0 + width + 18, sy + 9];
        if (placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])) continue;
        placed.push(box);

        ctx.beginPath();
        ctx.arc(sx, sy, 4, 0, 2 * Math.PI);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#111';
        ctx.stroke();
        ctx.textAlign = flip ? 'right' : 'left';
        const tx = sx + (flip ? -9 : 9);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgb(255 255 255 / 90%)';
        ctx.strokeText(name, tx, sy);
        ctx.fillStyle = '#111';
        ctx.fillText(name, tx, sy);
      }
    }
  });
}

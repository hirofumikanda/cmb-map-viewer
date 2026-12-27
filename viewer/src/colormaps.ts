/** 低温から高温へ、等間隔に並べた色 */
export const COLORMAPS: Record<string, { label: string; colors: string[] }> = {
  rdylbu: {
    label: '青 – 黄 – 赤',
    colors: [
      '#313695', '#4575b4', '#74add1', '#abd9e9', '#e0f3f8', '#ffffbf',
      '#fee090', '#fdae61', '#f46d43', '#d73027', '#a50026',
    ],
  },
  planck: {
    label: 'Planck風',
    colors: ['#0000ff', '#00a0ff', '#50d8ff', '#ffedd9', '#ffb400', '#ff4b00', '#640000'],
  },
  rdbu: {
    label: '青 – 白 – 赤',
    colors: [
      '#053061', '#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7',
      '#fddbc7', '#f4a582', '#d6604d', '#b2182b', '#67001f',
    ],
  },
  gray: { label: 'グレー', colors: ['#000000', '#ffffff'] },
};

const MASK_COLOR = [20, 22, 26];
const MASK_OPACITY = 0.6;

/** マスク表示用に暗くした色 */
export function dim(hex: string): string {
  const rgb = MASK_COLOR.map((m, i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    return Math.round(c + (m - c) * MASK_OPACITY);
  });
  return `rgb(${rgb.join(',')})`;
}

import type { Coordinate } from 'ol/coordinate';
import { addCoordinateTransforms, addProjection } from 'ol/proj';
import Projection from 'ol/proj/Projection';

/**
 * 銀河座標の正距円筒図法。天球を内側から見る慣例に従い、銀経は左向きに増加する(x = -l)。
 * pipeline/projection.py と同じ規約で、タイルはこの図法で作られている。
 */
export const galactic = new Projection({
  code: 'CMB:GALACTIC',
  units: 'degrees',
  extent: [-180, -90, 180, 90],
  global: true,
});

// 面積が正距円筒の中心付近と等しくなる縮尺(1単位 ≒ 1度)。楕円の半径は 2A × A
const A = (Math.SQRT2 * 180) / Math.PI;

/** モルワイデ図法(正積)。銀河中心が中央で、銀経の向きは galactic と同じ */
export const mollweide = new Projection({
  code: 'CMB:MOLLWEIDE',
  units: 'degrees',
  extent: [-2 * A, -A, 2 * A, A],
});

const clamp = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));

function toMollweide([x, y]: Coordinate): Coordinate {
  // 2θ + sin2θ = π sin(b) をニュートン法で解く
  const target = Math.PI * Math.sin((clamp(y, 90) * Math.PI) / 180);
  let t = (clamp(y, 90) * Math.PI) / 180;
  for (let i = 0; i < 60; i++) {
    const slope = 2 + 2 * Math.cos(2 * t);
    if (slope < 1e-14) break; // 極
    const step = (2 * t + Math.sin(2 * t) - target) / slope;
    t = clamp(t - step, Math.PI / 2);
    if (Math.abs(step) < 1e-13) break;
  }
  return [(2 * A * x * Math.cos(t)) / 180, A * Math.sin(t)];
}

/** 楕円の外側は、最も近い縁の経度・緯度に寄せる */
function fromMollweide([x, y]: Coordinate): Coordinate {
  const s = clamp(y / A, 1);
  const t = Math.asin(s);
  const c = Math.cos(t);
  const b = (Math.asin(clamp((2 * t + Math.sin(2 * t)) / Math.PI, 1)) * 180) / Math.PI;
  return [c < 1e-9 ? 0 : clamp((180 * x) / (2 * A * c), 180), b];
}

addProjection(galactic);
addProjection(mollweide);
addCoordinateTransforms(galactic, mollweide, toMollweide, fromMollweide);

/** 地図のx座標(何周していてもよい)を銀経[0, 360)にする */
export function xToLongitude(x: number): number {
  return (((-x % 360) + 360) % 360) % 360;
}

/** 全天の範囲内か(正距円筒は左右に回り込むので緯度だけを見る) */
export function insideSky([x, y]: Coordinate, projection: Projection): boolean {
  if (projection === mollweide) return (x / (2 * A)) ** 2 + (y / A) ** 2 <= 1;
  return Math.abs(y) <= 90;
}

/** 地図座標を正距円筒の(x, y)にする */
export const toGalactic = (c: Coordinate, projection: Projection): Coordinate =>
  projection === mollweide ? fromMollweide(c) : [c[0], c[1]];

export const fromGalactic = (c: Coordinate, projection: Projection): Coordinate =>
  projection === mollweide ? toMollweide(c) : [c[0], c[1]];

/** 選択肢の順。先頭が既定 */
export const PROJECTIONS = {
  mollweide: { label: 'モルワイデ図法(楕円)', projection: mollweide },
  equirectangular: { label: '正距円筒図法', projection: galactic },
};
export type ProjectionId = keyof typeof PROJECTIONS;

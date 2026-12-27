import Projection from 'ol/proj/Projection';
import { addProjection } from 'ol/proj';

/**
 * 銀河座標の正距円筒図法。天球を内側から見る慣例に従い、銀経は左向きに増加する(x = -l)。
 * pipeline/projection.py と同じ規約。
 */
export const galactic = new Projection({
  code: 'CMB:GALACTIC',
  units: 'degrees',
  extent: [-180, -90, 180, 90],
  global: true,
});
addProjection(galactic);

/** 地図のx座標(何周していてもよい)を銀経[0, 360)にする */
export function xToLongitude(x: number): number {
  return (((-x % 360) + 360) % 360) % 360;
}

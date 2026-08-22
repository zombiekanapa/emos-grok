export type Coord = { lat: number; lng: number };

export const ORIGIN: Coord = { lat: 53.4248, lng: 14.5517 };

export function haversineKm(a: Coord, b: Coord): number {
  const r = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function walkMin(km: number): number {
  return Math.max(1, Math.round(km * 12));
}

export function fmtKm(km: number): string {
  if (km < 0.1) return `${Math.round(km * 1000)} M`;
  return `${km.toFixed(km < 10 ? 1 : 0)} KM`;
}

export function fmtCoord(c: Coord): string {
  return `${c.lat.toFixed(4)} N  ${c.lng.toFixed(4)} E`;
}

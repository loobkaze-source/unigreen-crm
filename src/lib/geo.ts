export type LatLng = { lat: number; lng: number };

/**
 * Latitude and longitude out of a Google Maps URL, or null. Short links
 * (maps.app.goo.gl) do not carry them. A pair of whole numbers, "?q=13,100",
 * is somebody's placeholder rather than a place. The same reading as
 * scripts/export-site-locations.mjs.
 */
export function coordsFromMapUrl(url: string | null | undefined): LatLng | null {
  if (!url) return null;
  const m =
    /[?&]q=(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/.exec(url) ??
    /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(url);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (Number.isInteger(lat) && Number.isInteger(lng)) return null;
  return { lat, lng };
}

/** Metres between two points, as the crow flies. */
export function distanceM(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

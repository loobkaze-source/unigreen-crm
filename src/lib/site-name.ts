/**
 * A Shell or PTT station's GSD ID is stored at the front of its site name,
 * "10042221_…". It stays there: quotations (stationOf in lib/quotation), the
 * import scripts and every page that shows only a site's name read it from the
 * name. These two are how the site pages take it apart and put it back.
 */
export const GSD_ID = /^\d{8}$/;

export function splitSiteName(stored: string): { gsdId: string; name: string } {
  const m = stored.match(/^\s*(\d{8})_\s*(\S.*)$/);
  return m ? { gsdId: m[1], name: m[2] } : { gsdId: "", name: stored };
}

/** `name` may still carry a code (pasted whole): the one in `gsdId` wins. */
export function joinSiteName(gsdId: string, name: string): string {
  return gsdId ? `${gsdId}_${splitSiteName(name).name}` : name;
}

/** GSD ID and name, for a line that runs them together. */
export function siteParts(stored: string | null | undefined): string[] {
  if (!stored) return [];
  const { gsdId, name } = splitSiteName(stored);
  return gsdId ? [`GSD ${gsdId}`, name] : [name];
}

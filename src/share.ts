// Share links: #s=<slot>&c=<limit>&p=<name>~<lat>~<lon>,<name>~<lat>~<lon>
// "," and "~" separate the parts, so both are escaped inside names.

export const encodeName = (name: string) => encodeURIComponent(name).replace(/~/g, '%7E');

const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** People in a link. Reads the raw text, because URLSearchParams would unescape the names before the split. */
export function parsePeople(hash: string): { name: string; lat: number; lon: number }[] {
  let raw = hash.replace(/^#/, '').split('&').find((x) => x.startsWith('p='))?.slice(2) || '';
  if (!raw.includes('~')) raw = decode(raw); // some chat apps escape the whole link once more
  return raw.split(',').flatMap((part) => {
    const [name, lat, lon] = part.split('~');
    return lat && lon && Number.isFinite(+lat) && Number.isFinite(+lon) ? [{ name: decode(name), lat: +lat, lon: +lon }] : [];
  });
}

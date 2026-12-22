export const CARD_MEDIA_URL_PATTERN =
  /\/media\/cards\/[^?]+\.(?:webp|png|jpe?g)(?:\?.*)?$/i;

export function resolveMediaUrl(
  relativePath: string,
  base = import.meta.env.BASE_URL || '/',
  hashes: Readonly<Record<string, string>> = __CARD_MEDIA_HASHES__,
): string {
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedRel = relativePath.replace(/^\/+/, '');
  const url = `${normalizedBase}${normalizedRel}`;
  const hash = hashes[normalizedRel];
  return hash ? `${url}?v=${hash}` : url;
}

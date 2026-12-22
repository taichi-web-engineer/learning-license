import { describe, expect, it } from 'vitest';
import { CARD_MEDIA_URL_PATTERN, resolveMediaUrl } from './mediaUrl';

describe('card media URL versioning and Workbox cache matching', () => {
  it('appends a per-file content hash query to card images for HTTP cache busting', () => {
    const resolved = resolveMediaUrl(
      'media/cards/sym-001.webp',
      '/learning-license/',
    );
    expect(resolved).toMatch(
      /^\/learning-license\/media\/cards\/sym-001\.webp\?v=[0-9a-f]{8}$/,
    );
    expect(
      resolveMediaUrl('/media/cards/sym-001.webp', '/learning-license'),
    ).toBe(resolved);
    expect(resolveMediaUrl('media/cards/unknown.webp', '/')).toBe(
      '/media/cards/unknown.webp',
    );
  });

  it('matches versioned card media URLs in the Workbox CacheFirst pattern', () => {
    const versionedUrl = resolveMediaUrl(
      'media/cards/sym-001.webp',
      'https://example.com/learning-license/',
    );
    expect(CARD_MEDIA_URL_PATTERN.test(versionedUrl)).toBe(true);
    expect(
      CARD_MEDIA_URL_PATTERN.test(
        'https://example.com/learning-license/icon.svg?v=12345678',
      ),
    ).toBe(false);
  });
});

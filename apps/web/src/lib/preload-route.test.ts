import { describe, expect, it, vi } from 'vitest';
import { getRouter } from '#/router';
import { preloadRoute } from './preload-route';

describe('preloadRoute', () => {
  it.each([
    ['/_app/track/$type/', '/track/$type/'],
    ['/_app/sessions/$eventId', '/sessions/$eventId'],
  ] as const)('loads the code for %s', (id, fullPath) => {
    const router = getRouter();
    const loadRouteChunk = vi.fn(async () => undefined);
    preloadRoute({ routesById: router.routesById, loadRouteChunk: loadRouteChunk as never }, id);
    expect(loadRouteChunk).toHaveBeenCalledWith(expect.objectContaining({ id, fullPath }));
  });

  it('ignores a failed download, because opening the page tries again', async () => {
    const router = getRouter();
    const failing = vi.fn(() => Promise.reject(new TypeError('offline')));
    expect(() =>
      preloadRoute({ routesById: router.routesById, loadRouteChunk: failing as never }, '/_app/track/$type/'),
    ).not.toThrow();
  });
});

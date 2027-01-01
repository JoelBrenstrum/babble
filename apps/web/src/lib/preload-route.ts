import type { RegisteredRouter, RouteIds } from '@tanstack/react-router';

export function preloadRoute(
  router: Pick<RegisteredRouter, 'routesById' | 'loadRouteChunk'>,
  id: RouteIds<RegisteredRouter['routeTree']>,
): void {
  void router.loadRouteChunk(router.routesById[id])?.catch(() => undefined);
}

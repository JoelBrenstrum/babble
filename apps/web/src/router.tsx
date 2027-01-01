import { QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { createIsomorphicFn } from '@tanstack/react-start';
import { setResponseHeader } from '@tanstack/react-start/server';
import { PageSpinner } from './components/ui/spinner';
import { captureInstallPrompt } from './lib/install-prompt';
import { PERSIST_MAX_AGE_MS, setupQueryPersistence } from './lib/query-persistence';
import { contentSecurityPolicy } from './lib/security-headers';
import { routeTree } from './routeTree.gen';

const requestNonce = createIsomorphicFn()
  .server(() => {
    if (import.meta.env.DEV || !process.env.SUPABASE_URL) return undefined;
    const nonce = crypto.randomUUID().replace(/-/g, '');
    setResponseHeader(
      'Content-Security-Policy',
      contentSecurityPolicy({ nonce, supabaseUrl: process.env.SUPABASE_URL }),
    );
    return nonce;
  })
  .client(() => undefined);

export function getRouter() {
  captureInstallPrompt();
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: PERSIST_MAX_AGE_MS,
        retry: 1,
        // useResumeRefresh refetches when the app comes back, so refetching on focus as well would load everything twice.
        refetchOnWindowFocus: false,
      },
    },
  });
  if (typeof window !== 'undefined') setupQueryPersistence(queryClient);
  return createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: ({ location }) => !location.state.keepScroll,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
    defaultPendingComponent: () => <PageSpinner />,
    defaultPendingMs: 150,
    defaultPendingMinMs: 300,
    ssr: { nonce: requestNonce() },
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
  interface HistoryState {
    keepScroll?: boolean;
  }
}

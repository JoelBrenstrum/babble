import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { authEventUserId, syncClock, toBabbleError } from '@babble/api';
import { NotifyProvider, refetchFailed, type Notify } from '@babble/api/react';
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useLocation,
  useRouter,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useCallback, useEffect, type ReactNode } from 'react';
import { CenteredPage } from '#/components/shell/centered-page';
import { UpdateBanner } from '#/components/shell/update-banner';
import { Button } from '#/components/ui/button';
import { PageSpinner } from '#/components/ui/spinner';
import { StatusMessage } from '#/components/ui/status';
import { ToastProvider, useToast } from '#/components/ui/toast';
import { authEffects } from '#/lib/auth-listener';
import { loadBabble } from '#/lib/babble';
import { configProblem } from '#/lib/config-problem';
import { clearPersistedQueries } from '#/lib/query-persistence';
import { themeBootScript, themeColorMeta } from '#/lib/theme';
import { reloadForRelease, useNewRelease } from '#/lib/release';
import { reloadPage } from '#/lib/reload';
import { useResumeRefresh } from '#/lib/resume';
import { registerServiceWorker } from '#/lib/service-worker';
import { clearAccountStorage } from '#/lib/storage';
import appCss from '../styles.css?url';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'babble' },
      { name: 'description', content: 'A calm, detailed baby tracker for sleep, feeds, nappies and more.' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'babble' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
    ],
    scripts: [{ children: themeBootScript }],
  }),
  beforeLoad: async () => ({ babble: await loadBabble() }),
  shellComponent: RootDocument,
  component: RootComponent,
  pendingComponent: () => <PageSpinner />,
  errorComponent: RootError,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
        {themeColorMeta.map((tag) => (
          <meta key={tag.media} {...tag} />
        ))}
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient, babble } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    const sync = () => void syncClock(babble.client);
    const onVisible = () => document.visibilityState === 'visible' && sync();
    sync();
    const id = setInterval(sync, 10 * 60_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [babble]);

  useEffect(() => registerServiceWorker(), []);

  const reloadStuckNavigation = useCallback(() => {
    if (router.state.status === 'pending') void router.invalidate();
  }, [router]);
  const resume = useResumeRefresh(queryClient, reloadStuckNavigation);

  useEffect(() => {
    let userId: string | null | undefined = babble.startedAs ?? undefined;
    const { data } = babble.client.auth.onAuthStateChange((event, session) => {
      const nextUserId = authEventUserId(event, session?.user.id ?? null, babble.savedSession()?.user.id ?? null);
      const effects = authEffects(event, userId, nextUserId);
      if (effects.accountChanged) {
        clearAccountStorage();
        queryClient.clear();
        void clearPersistedQueries();
      }
      userId = nextUserId;
      if (effects.refresh) {
        void queryClient.invalidateQueries();
        void router.invalidate();
      } else if (event === 'TOKEN_REFRESHED') {
        void refetchFailed(queryClient);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [babble, queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ToastNotify>
          <Outlet />
          {resume.stalled ? (
            <UpdateBanner message="Couldn't refresh babble." onRefresh={reloadPage} onDismiss={resume.dismiss} />
          ) : (
            <ReleaseBanner />
          )}
        </ToastNotify>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function ToastNotify({ children }: { children: ReactNode }) {
  const toast = useToast();
  const notify = useCallback<Notify>(
    ({ message, action }) => toast({ message, action: action && { label: action.label, onClick: action.run } }),
    [toast],
  );
  return <NotifyProvider notify={notify}>{children}</NotifyProvider>;
}

function ReleaseBanner() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const newRelease = useNewRelease();
  if (!newRelease || pathname === '/chair') return null;
  return <UpdateBanner onRefresh={() => void reloadForRelease()} />;
}

function RootError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  const problem = configProblem(error);
  if (problem) {
    return (
      <CenteredPage>
        <h1 className="mb-4 text-title font-bold">babble isn't configured yet</h1>
        <StatusMessage tone="info">{problem}.</StatusMessage>
        <p className="mt-4 text-body text-ink-2">
          Whoever runs this server needs to set the missing setting (see <code>.env.example</code>), then restart the
          app.
        </p>
      </CenteredPage>
    );
  }
  const message = toBabbleError(error).message;
  return (
    <CenteredPage>
      <h1 className="mb-4 text-title font-bold">Something's not right</h1>
      <StatusMessage tone="danger">{message}</StatusMessage>
      <Button
        className="mt-6 self-start"
        onClick={() => {
          reset();
          void router.invalidate();
        }}
      >
        Try again
      </Button>
    </CenteredPage>
  );
}

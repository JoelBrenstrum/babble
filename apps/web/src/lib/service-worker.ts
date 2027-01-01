export const SHELL_CACHE_PREFIX = 'babble-shell-';
export const WORKER_UPDATE_TIMEOUT_MS = 8_000;

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = () =>
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => undefined);
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

async function currentRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  return 'serviceWorker' in navigator ? navigator.serviceWorker.getRegistration() : undefined;
}

export async function prepareRelease(): Promise<void> {
  await (await currentRegistration())?.update();
}

function activated(worker: ServiceWorker, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const settle = (ready: boolean) => {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      resolve(ready);
    };
    const timer = setTimeout(() => settle(false), timeoutMs);
    const check = () => {
      if (worker.state === 'activated') settle(true);
      else if (worker.state === 'redundant') settle(false);
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

// A new worker whose script is broken is dropped without an error, so check that its release was really saved.
async function updateWorker(
  registration: ServiceWorkerRegistration,
  release: string,
  timeoutMs: number,
): Promise<boolean> {
  await registration.update();
  const next = registration.installing ?? registration.waiting;
  if (next && !(await activated(next, timeoutMs))) return false;
  return caches.has(SHELL_CACHE_PREFIX + release);
}

// An unregistered worker still answers the reload of a page it controls, so its saved page has to go too.
async function removeWorker(registration: ServiceWorkerRegistration): Promise<void> {
  const names = (await caches.keys()).filter((name) => name.startsWith(SHELL_CACHE_PREFIX));
  await Promise.all(names.map((name) => caches.delete(name)));
  await registration.unregister();
}

// The worker answers page loads from its own release, so a reload shows the old version until the new one takes over.
// If it can't, removing the worker sends the next load to the server, as long as the server can be reached.
export async function adoptNewRelease(
  serverRelease: () => Promise<string | null>,
  timeoutMs = WORKER_UPDATE_TIMEOUT_MS,
): Promise<void> {
  const registration = await currentRegistration().catch(() => undefined);
  if (!registration) return;
  const release = await serverRelease();
  if (release === null) return;
  const ready = await updateWorker(registration, release, timeoutMs).catch(() => false);
  if (!ready) await removeWorker(registration).catch(() => undefined);
}

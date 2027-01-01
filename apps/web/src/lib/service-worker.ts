export const SHELL_CACHE_PREFIX = 'babble-shell-';
export const WORKER_UPDATE_TIMEOUT_MS = 8_000;
const REACHABLE_TIMEOUT_MS = 3_000;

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

function within<T>(work: Promise<T>, ms: number, otherwise: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), ms);
    void work
      .catch(() => otherwise)
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      });
  });
}

function activated(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const check = () => {
      if (worker.state === 'activated') resolve(true);
      else if (worker.state === 'redundant') resolve(false);
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

// A new worker whose script is broken is dropped without an error, so check that its release was really saved.
async function updateWorker(registration: ServiceWorkerRegistration, release: string): Promise<boolean> {
  await registration.update();
  const next = registration.installing ?? registration.waiting;
  if (next && !(await activated(next))) return false;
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
  stillWanted: () => boolean = () => true,
  timeoutMs = WORKER_UPDATE_TIMEOUT_MS,
): Promise<void> {
  const registration = await currentRegistration().catch(() => undefined);
  if (!registration) return;
  const deadline = Date.now() + timeoutMs;
  const release = await within(serverRelease(), timeoutMs, null);
  if (release === null) return;
  const update = updateWorker(registration, release);
  if (await within(update, deadline - Date.now(), false)) return;
  // The connection may have dropped during the update, and then the saved page is the only one left.
  if ((await within(serverRelease(), Math.min(timeoutMs, REACHABLE_TIMEOUT_MS), null)) === null) return;
  const finishedLate = await within(update, 0, false);
  if (finishedLate || !stillWanted()) return;
  await removeWorker(registration).catch(() => undefined);
}

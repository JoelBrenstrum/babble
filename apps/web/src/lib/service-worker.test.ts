import { afterEach, describe, expect, it, vi } from 'vitest';
import { adoptNewRelease, SHELL_CACHE_PREFIX } from './service-worker';

class FakeWorker extends EventTarget {
  constructor(public state: ServiceWorkerState) {
    super();
  }
  become(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

function register(installing: FakeWorker | null, update: () => Promise<void> = async () => undefined) {
  const registration = { installing, waiting: null, update, unregister: vi.fn(async () => true) };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration },
  });
  return registration;
}

function saveCaches(...names: string[]) {
  const saved = new Set(names);
  vi.stubGlobal('caches', {
    has: async (name: string) => saved.has(name),
    keys: async () => [...saved],
    delete: async (name: string) => saved.delete(name),
  });
  return saved;
}

const serverRelease = async () => 'r2';

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.unstubAllGlobals();
});

describe('adoptNewRelease', () => {
  it('does nothing where there is no service worker', async () => {
    await expect(adoptNewRelease(serverRelease)).resolves.toBeUndefined();
  });

  it('waits for the new worker to take over', async () => {
    saveCaches(`${SHELL_CACHE_PREFIX}r2`);
    const worker = new FakeWorker('installing');
    const registration = register(worker);
    let adopted = false;
    const adopting = adoptNewRelease(serverRelease).then(() => (adopted = true));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(adopted).toBe(false);
    worker.become('activated');
    await adopting;
    expect(registration.unregister).not.toHaveBeenCalled();
  });

  it('keeps a worker that has already updated', async () => {
    saveCaches(`${SHELL_CACHE_PREFIX}r1`, `${SHELL_CACHE_PREFIX}r2`);
    const registration = register(null);
    await adoptNewRelease(serverRelease);
    expect(registration.unregister).not.toHaveBeenCalled();
  });

  it('removes the old worker when the browser silently drops a broken new one', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    const registration = register(null);
    await adoptNewRelease(serverRelease);
    expect(registration.unregister).toHaveBeenCalled();
    expect(saved.size).toBe(0);
  });

  it('removes the old worker and its saved page when the new one fails or takes too long', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`, 'other');
    const failed = new FakeWorker('installing');
    const first = register(failed);
    const adopting = adoptNewRelease(serverRelease);
    await new Promise((resolve) => setTimeout(resolve, 5));
    failed.become('redundant');
    await adopting;
    expect(first.unregister).toHaveBeenCalled();
    expect([...saved]).toEqual(['other']);

    const second = register(new FakeWorker('installing'));
    await adoptNewRelease(serverRelease, 5);
    expect(second.unregister).toHaveBeenCalled();
  });

  it('keeps the worker when the server cannot be reached, so the app still opens', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    const registration = register(null, () => Promise.reject(new TypeError('offline')));
    await adoptNewRelease(async () => null);
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(saved.size).toBe(1);
  });
});

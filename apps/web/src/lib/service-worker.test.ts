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
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`, `${SHELL_CACHE_PREFIX}r2`);
    const worker = new FakeWorker('installing');
    const registration = register(worker);
    let adopted = false;
    const adopting = adoptNewRelease(serverRelease).then(() => (adopted = true));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(adopted).toBe(false);
    worker.become('activated');
    await adopting;
    expect(registration.unregister).not.toHaveBeenCalled();
    expect([...saved]).toEqual([`${SHELL_CACHE_PREFIX}r1`, `${SHELL_CACHE_PREFIX}r2`]);
  });

  it('keeps a worker that has already updated', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`, `${SHELL_CACHE_PREFIX}r2`);
    const registration = register(null);
    await adoptNewRelease(serverRelease);
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(saved.size).toBe(2);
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
    await adoptNewRelease(serverRelease, undefined, 5);
    expect(second.unregister).toHaveBeenCalled();
  });

  it('keeps the worker when the server cannot be reached, so the app still opens', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    const registration = register(null, () => Promise.reject(new TypeError('offline')));
    await adoptNewRelease(async () => null);
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(saved.size).toBe(1);
  });

  it('keeps the worker when the connection drops during the update', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    let online = true;
    const registration = register(null, async () => {
      online = false;
      throw new TypeError('offline');
    });
    await adoptNewRelease(async () => (online ? 'r2' : null));
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(saved.size).toBe(1);
  });

  it('gives up on a version check that never answers and keeps the worker', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    register(null);
    await adoptNewRelease(() => new Promise(() => undefined), undefined, 5);
    expect(saved.size).toBe(1);
  });

  it('gives up on an update that never finishes and lets the server answer the next load', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    const registration = register(null, () => new Promise(() => undefined));
    await adoptNewRelease(serverRelease, undefined, 5);
    expect(registration.unregister).toHaveBeenCalled();
    expect(saved.size).toBe(0);
  });

  it('keeps a release that finished saving just after the time limit', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    let finishUpdate = () => {};
    const registration = register(null, () => new Promise((resolve) => (finishUpdate = resolve)));
    let checks = 0;
    const release = async () => {
      checks += 1;
      if (checks === 2) {
        saved.add(`${SHELL_CACHE_PREFIX}r2`);
        finishUpdate();
      }
      return 'r2';
    };
    await adoptNewRelease(release, undefined, 5);
    expect(checks).toBe(2);
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(saved.size).toBe(2);
  });

  it('keeps the saved page when the reload is no longer wanted', async () => {
    const saved = saveCaches(`${SHELL_CACHE_PREFIX}r1`);
    const registration = register(null);
    await adoptNewRelease(serverRelease, () => false);
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(saved.size).toBe(1);
  });
});

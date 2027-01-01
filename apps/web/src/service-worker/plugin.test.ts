import { describe, expect, it, vi } from 'vitest';
import { precachedAssets, serviceWorkerSource } from './plugin';

const ORIGIN = 'https://babble.test';
const html = (...assets: string[]) => assets.map((path) => `<script src="${path}"></script>`).join('');
const pathOf = (input: unknown) => new URL(input instanceof Request ? input.url : String(input), ORIGIN).pathname;

class FakeCache {
  entries = new Map<string, string>();
  constructor(private load: (path: string) => Promise<Response>) {}
  put = async (key: unknown, response: Response) => void this.entries.set(pathOf(key), await response.clone().text());
  add = async (path: string) => this.put(path, await this.load(path));
  match = async (key: unknown) => {
    const body = this.entries.get(pathOf(key));
    return body === undefined ? undefined : new Response(body);
  };
}

function browser() {
  const stores = new Map<string, FakeCache>();
  const server: { shell: string; online: boolean } = { shell: '', online: true };
  const load = vi.fn(async (input: unknown) => {
    if (!server.online) throw new TypeError('Failed to fetch');
    const path = pathOf(input);
    return new Response(path === '/' ? server.shell : `network ${path}`);
  });
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new FakeCache(load));
      return stores.get(name)!;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (key: unknown) => {
      for (const store of stores.values()) {
        const found = await store.match(key);
        if (found) return found;
      }
      return undefined;
    },
  };

  function start(release: string, assets: string[]) {
    const listeners: Record<string, (event: unknown) => void> = {};
    const self = {
      location: { origin: ORIGIN },
      skipWaiting: vi.fn(async () => undefined),
      clients: { claim: async () => undefined },
      addEventListener: (type: string, listener: (event: unknown) => void) => void (listeners[type] = listener),
    };
    // eslint-disable-next-line no-new-func
    new Function('self', 'caches', 'fetch', serviceWorkerSource(release, assets))(self, caches, load);
    const run = async (type: string) => {
      let done: Promise<unknown> = Promise.resolve();
      listeners[type]!({ waitUntil: (promise: Promise<unknown>) => (done = promise) });
      await done;
    };
    const request = async (path: string, mode = 'no-cors', method = 'GET') => {
      let response: Promise<Response> | null = null;
      const pending: Promise<unknown>[] = [];
      listeners.fetch!({
        request: { url: new URL(path, ORIGIN).href, mode, method, toString: () => path },
        respondWith: (promise: Promise<Response>) => (response = promise),
        waitUntil: (promise: Promise<unknown>) => pending.push(promise),
      });
      const body = response ? await (await (response as Promise<Response>)).text() : null;
      await Promise.all(pending);
      return body;
    };
    return { install: () => run('install'), activate: () => run('activate'), request, self };
  }
  return { start, server, stores, load };
}

describe('precachedAssets', () => {
  it('keeps hashed files and skips older font formats, maps and everything else', () => {
    expect(precachedAssets(['sw.js', 'assets/b.js', 'assets/a.woff', 'assets/a.woff2', 'assets/b.js.map'])).toEqual([
      '/assets/a.woff2',
      '/assets/b.js',
    ]);
  });
});

describe('service worker', () => {
  it('opens any page offline once installed', async () => {
    const { start, server } = browser();
    server.shell = html('/assets/a.js');
    const worker = start('r1', ['/assets/a.js', '/assets/lazy.js']);
    await worker.install();
    server.online = false;
    expect(await worker.request('/timeline', 'navigate')).toBe(server.shell);
    expect(await worker.request('/assets/lazy.js')).toBe('network /assets/lazy.js');
  });

  it('leaves the API, static files, other sites and writes alone', async () => {
    const { start, server } = browser();
    server.shell = html('/assets/a.js');
    const worker = start('r1', ['/assets/a.js']);
    await worker.install();
    expect(await worker.request('/api/version')).toBeNull();
    expect(await worker.request('/api/health', 'navigate')).toBeNull();
    expect(await worker.request('/pi/setup.sh', 'navigate')).toBeNull();
    expect(await worker.request('https://abc.supabase.co/rest/v1/events')).toBeNull();
    expect(await worker.request('/_serverFn/config', 'cors', 'POST')).toBeNull();
  });

  it('does not install when the page belongs to another release', async () => {
    const { start, server, stores } = browser();
    server.shell = html('/assets/other.js');
    const worker = start('r2', ['/assets/a.js']);
    await expect(worker.install()).rejects.toThrow('another release');
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
    expect(stores.size).toBe(0);
  });

  it('keeps serving its own page while a newer release is live', async () => {
    const { start, server } = browser();
    const first = html('/assets/a.js');
    server.shell = first;
    const worker = start('r1', ['/assets/a.js']);
    await worker.install();
    server.shell = html('/assets/new.js');
    expect(await worker.request('/', 'navigate')).toBe(first);
    expect(await worker.request('/', 'navigate')).toBe(first);
  });

  it('picks up a changed page of the same release on the next open', async () => {
    const { start, server } = browser();
    server.shell = html('/assets/a.js');
    const worker = start('r1', ['/assets/a.js']);
    await worker.install();
    server.shell = `${html('/assets/a.js')}<meta content="new nonce">`;
    await worker.request('/', 'navigate');
    expect(await worker.request('/', 'navigate')).toBe(server.shell);
  });

  it('downloads only the files that changed in a new release', async () => {
    const { start, server, stores, load } = browser();
    server.shell = html('/assets/a.js');
    await start('r1', ['/assets/a.js', '/assets/same.js']).install();
    load.mockClear();
    server.shell = html('/assets/b.js');
    const updated = start('r2', ['/assets/b.js', '/assets/same.js']);
    await updated.install();
    expect(load.mock.calls.map(([input]) => pathOf(input))).toEqual(['/', '/assets/b.js']);
    await updated.activate();
    server.online = false;
    stores.delete('babble-shell-r1');
    expect(await updated.request('/', 'navigate')).toBe(server.shell);
    expect(await updated.request('/assets/b.js')).toBe('network /assets/b.js');
    expect(await updated.request('/assets/same.js')).toBe('network /assets/same.js');
  });

  it('keeps the previous release for open tabs and removes older ones', async () => {
    const { start, server, stores } = browser();
    for (const release of ['r1', 'r2', 'r3']) {
      server.shell = html(`/assets/${release}.js`);
      const worker = start(release, [`/assets/${release}.js`]);
      await worker.install();
      await worker.activate();
    }
    expect([...stores.keys()]).toEqual(['babble-shell-r2', 'babble-shell-r3']);
  });
});

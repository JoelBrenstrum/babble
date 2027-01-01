/* global RELEASE, ASSETS, CACHE_PREFIX */
const CACHE = CACHE_PREFIX + RELEASE;
const SHELL = '/';

function assetsIn(html) {
  return [...html.matchAll(/\/assets\/[\w.-]+/g)].map(([path]) => path);
}

// While a deploy rolls out, the page can come from a different release than this worker's files.
async function fetchShell() {
  const response = await fetch(SHELL, { cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error(`The app page answered ${response.status}`);
  const assets = assetsIn(await response.clone().text());
  if (assets.length === 0 || assets.some((path) => !ASSETS.includes(path))) {
    throw new Error('The app page belongs to another release');
  }
  return response;
}

async function refreshShell() {
  const response = await fetchShell();
  const cache = await caches.open(CACHE);
  await cache.put(SHELL, response);
}

async function saveAsset(cache, path) {
  const saved = await caches.match(path);
  if (saved) return cache.put(path, saved);
  return cache.add(path);
}

async function install() {
  try {
    await refreshShell();
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map((path) => saveAsset(cache, path)));
  } catch (error) {
    await caches.delete(CACHE);
    throw error;
  }
  await self.skipWaiting();
}

// A tab opened before this release may still load its own files, so the release before this one is kept.
async function activate() {
  const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE);
  await Promise.all(names.slice(0, -1).map((name) => caches.delete(name)));
  await self.clients.claim();
}

function isPage(request, url) {
  return (
    request.mode === 'navigate' && !url.pathname.startsWith('/api/') && !url.pathname.split('/').at(-1).includes('.')
  );
}

async function page(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(SHELL)) ?? fetch(request);
}

async function asset(request) {
  return (await caches.match(request)) ?? fetch(request);
}

self.addEventListener('install', (event) => event.waitUntil(install()));
self.addEventListener('activate', (event) => event.waitUntil(activate()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (isPage(request, url)) {
    event.respondWith(page(request));
    event.waitUntil(refreshShell().catch(() => undefined));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(asset(request));
  }
});

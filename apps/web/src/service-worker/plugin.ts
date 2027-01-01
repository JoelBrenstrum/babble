import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { SHELL_CACHE_PREFIX } from '../lib/service-worker';

export function precachedAssets(fileNames: readonly string[]): string[] {
  return fileNames
    .filter((name) => name.startsWith('assets/') && !name.endsWith('.woff') && !name.endsWith('.map'))
    .map((name) => `/${name}`)
    .sort();
}

export function serviceWorkerSource(release: string, assets: readonly string[]): string {
  const worker = readFileSync(resolve(import.meta.dirname, 'worker.js'), 'utf8');
  return `const CACHE_PREFIX = ${JSON.stringify(SHELL_CACHE_PREFIX)};\nconst RELEASE = ${JSON.stringify(release)};\nconst ASSETS = ${JSON.stringify(assets)};\n${worker}`;
}

export function serviceWorker(release: string): Plugin {
  return {
    name: 'babble-service-worker',
    apply: 'build',
    applyToEnvironment: (environment) => environment.name === 'client',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: serviceWorkerSource(release, precachedAssets(Object.keys(bundle))),
        });
      },
    },
  };
}

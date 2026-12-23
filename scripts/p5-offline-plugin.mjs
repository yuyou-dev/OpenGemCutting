import { readFile } from 'node:fs/promises';

// p5 downloads translations of its own console messages from a public CDN as soon
// as it loads. The workbench never shows them, so nothing should leave the page.
const messages = /[\\/]p5[\\/]dist[\\/]fes-[^\\/]+\.js$/;
const download = /let translationPromise = new Promise\(async \(resolve\) => \{[\s\S]*?\n\}\);\n/;

export function withoutP5Download(code) {
  if (!download.test(code)) throw new Error('p5 changed how it loads translations; review scripts/p5-offline-plugin.mjs');
  return code.replace(download, 'let translationPromise = Promise.resolve();\n');
}

export function p5OfflinePlugin() {
  return {
    name: 'p5-offline',
    // The development server bundles dependencies separately, before `transform`.
    config: () => ({ optimizeDeps: { esbuildOptions: { plugins: [{
      name: 'p5-offline',
      setup: (build) => build.onLoad({ filter: messages }, async ({ path }) => ({ contents: withoutP5Download(await readFile(path, 'utf8')), loader: 'js' })),
    }] } } }),
    transform: (code, id) => messages.test(id.split('?')[0]) ? { code: withoutP5Download(code), map: null } : null,
  };
}

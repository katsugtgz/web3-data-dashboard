import type { Plugin } from 'vite';

/** Publish only the API base already visible to the browser; never export the rest of env. */
export function originManifest(): Plugin {
  let apiBase = '';
  return {
    name: 'radar-origin-manifest',
    configResolved(config) { apiBase = (config.env.VITE_API_BASE ?? '').replace(/\/+$/, ''); },
    generateBundle() {
      this.emitFile({ type:'asset', fileName:'radar-origin.json', source:JSON.stringify({ apiBase }) });
    },
  };
}

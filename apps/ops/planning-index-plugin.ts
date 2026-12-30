import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { archiveUrl } from './accra-tiles';
import { buildPlaceIndex } from './place-index';
import { buildRoadIndex } from './road-index';

const id = 'virtual:accra-planning/';
const sources = { places: buildPlaceIndex, roads: buildRoadIndex };
type IndexName = keyof typeof sources;

async function pack(key: IndexName) {
  return gzipSync(JSON.stringify(await sources[key]()));
}

// Serve two independent assets. Opening the dashboard or viewing a route needs neither.
export function planningIndexes(): Plugin {
  let dev = false;
  return {
    name: 'trotxi-planning-indexes',
    configureServer(server) {
      dev = true;
      const pending = new Map<IndexName, Promise<Buffer>>();
      for (const name of Object.keys(sources) as IndexName[]) {
        server.middlewares.use('/planning-data/' + name + '.bin', async (_req, res, next) => {
          try {
            if (!pending.has(name)) pending.set(name, pack(name));
            const bytes = await pending.get(name);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.end(bytes);
          } catch (error) {
            pending.delete(name);
            next(error);
          }
        });
      }
    },
    resolveId(name) {
      if (name === id + 'places' || name === id + 'roads') return '\0' + name;
    },
    async load(name) {
      if (!name.startsWith('\0' + id)) return;
      const key = name.slice(id.length + 1) as IndexName;
      this.addWatchFile(fileURLToPath(archiveUrl));
      if (dev) return 'export default "/planning-data/' + key + '.bin"';
      const ref = this.emitFile({
        type: 'asset',
        name: 'accra-' + key + '.bin',
        source: await pack(key),
      });
      return 'export default import.meta.ROLLUP_FILE_URL_' + ref;
    },
  };
}

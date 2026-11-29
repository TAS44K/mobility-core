import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { FileSource, PMTiles } from 'pmtiles';
import type { Plugin } from 'vite';

const id = 'virtual:accra-reference';
const bundle = new URL('../trotxi_driver/assets/maps/greater-accra/', import.meta.url);
const path = (name: string) => fileURLToPath(new URL(name, bundle));
const minZoom = 0;
const maxZoom = 12;
const cell = (lon: number, lat: number, z: number) => [
  Math.floor(((lon + 180) / 360) * 2 ** z),
  Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z),
];

// The normal basemap comes from /bootstrap. Build a lazy, same-origin fallback
// from the licensed driver archive for times when the remote tile service is offline.
export function accraReference(): Plugin {
  let archive: Promise<PMTiles> | undefined;
  const open = () =>
    (archive ??= readFile(path('basemap.pmtiles')).then(
      (bytes) => new PMTiles(new FileSource(new File([new Uint8Array(bytes)], 'greater-accra'))),
    ));
  return {
    name: 'trotxi-accra-reference',
    async generateBundle() {
      for (const filename of ['NOTICE', 'NOTO-LICENSE'])
        this.emitFile({
          type: 'asset',
          fileName: 'licenses/greater-accra-' + filename + '.txt',
          source: await readFile(path(filename + '.txt')),
        });
    },
    resolveId(name) {
      if (name === id || name.startsWith(id + '/')) return '\0' + name;
    },
    async load(name) {
      if (!name.startsWith('\0' + id)) return;
      this.addWatchFile(path('basemap.pmtiles'));
      const pm = await open();
      const header = await pm.getHeader();
      const groups = new Map<string, number[][]>();
      for (let z = minZoom; z <= maxZoom; z++) {
        const [west, north] = cell(header.minLon, header.maxLat, z);
        const [east, south] = cell(header.maxLon, header.minLat, z);
        for (let x = west; x <= east; x++)
          for (let y = north; y <= south; y++) {
            const group = [z, Math.floor(x / 4), Math.floor(y / 4)].join('/');
            const list = groups.get(group) ?? [];
            list.push([z, x, y]);
            groups.set(group, list);
          }
      }
      if (name === '\0' + id) {
        const chunks = [...groups.keys()].map(
          (key) => JSON.stringify(key) + ':()=>import(' + JSON.stringify(id + '/' + key) + ')',
        );
        return 'export const chunks={' + chunks.join(',') + '};';
      }
      const group = name.slice(id.length + 2);
      const data: Record<string, string> = {};
      if (group === 'glyphs') {
        for (const font of ['Noto Sans Regular', 'Noto Sans Medium']) {
          for (const range of ['0-255', '256-511', '512-767']) {
            const glyph = path('fonts/' + font + '/' + range + '.pbf');
            this.addWatchFile(glyph);
            data[font + '/' + range] = gzipSync(await readFile(glyph)).toString('base64');
          }
        }
      } else {
        for (const [z, x, y] of groups.get(group) ?? []) {
          const tile = await pm.getZxy(z, x, y);
          if (tile)
            data[[z, x, y].join('/')] = gzipSync(new Uint8Array(tile.data)).toString('base64');
        }
      }
      return 'export default ' + JSON.stringify(data);
    },
  };
}

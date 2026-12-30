import { readFile } from 'node:fs/promises';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { FileSource, PMTiles } from 'pmtiles';

export const archiveUrl = new URL(
  '../trotxi_driver/assets/maps/greater-accra/basemap.pmtiles',
  import.meta.url,
);

// Only the planning indexes need street-level detail. The reference basemap stays at z12.
export async function* accraTiles() {
  const bytes = await readFile(archiveUrl);
  const archive = new PMTiles(new FileSource(new File([new Uint8Array(bytes)], 'greater-accra')));
  const bounds = await archive.getHeader();
  const z = 14;
  const column = (lon: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
  const row = (lat: number) =>
    Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);
  for (let x = column(bounds.minLon); x <= column(bounds.maxLon); x++)
    for (let y = row(bounds.maxLat); y <= row(bounds.minLat); y++) {
      const data = await archive.getZxy(z, x, y);
      if (data) yield { tile: new VectorTile(new PbfReader(new Uint8Array(data.data))), x, y, z };
    }
}

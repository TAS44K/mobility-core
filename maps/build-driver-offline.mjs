// Prepare the committed driver basemap. No downloads happen during app builds.
import { createHash } from 'node:crypto';
import { format, resolveConfig } from 'prettier';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const formatOptions = { ...(await resolveConfig(fileURLToPath(import.meta.url))), parser: 'json' };
const json = (value) => format(JSON.stringify(value), formatOptions);
const archive = process.argv[2];
const license = process.argv[3];
if (!archive || !license)
  throw new Error('Usage: node maps/build-driver-offline.mjs EXTRACT.pmtiles NOTO_LICENSE');
const target = join(root, 'apps/trotxi_driver/assets/maps/greater-accra');
const bytes = readFileSync(archive);
if (
  bytes.length < 127 ||
  bytes.subarray(0, 7).toString() !== 'PMTiles' ||
  bytes[7] !== 3 ||
  bytes[99] !== 1 ||
  bytes[101] !== 14
)
  throw new Error('Expected a complete PMTiles v3 vector archive through zoom 14');
const bounds = [102, 106, 110, 114].map((offset) => bytes.readInt32LE(offset) / 1e7);
if (JSON.stringify(bounds) !== JSON.stringify([-0.65, 5.35, 0.25, 6.05]))
  throw new Error('Unexpected operating area');
if (Number(bytes.readBigUInt64LE(56) + bytes.readBigUInt64LE(64)) !== bytes.length)
  throw new Error('Truncated archive');
mkdirSync(target, { recursive: true });
copyFileSync(archive, join(target, 'basemap.pmtiles'));
for (const theme of ['light', 'dark']) {
  const style = JSON.parse(readFileSync(join(root, 'maps/dist', `style.${theme}.json`)));
  if (style.sprite || Object.keys(style.sources).join() !== 'openmaptiles')
    throw new Error('Review new external style resources');
  style.sources.openmaptiles.url = 'pmtiles://basemap.pmtiles';
  style.glyphs = 'fonts/{fontstack}/{range}.pbf';
  writeFileSync(join(target, `style.${theme}.json`), await json(style));
}
for (const stack of ['Noto Sans Regular', 'Noto Sans Medium']) {
  const fonts = join(target, 'fonts', stack);
  mkdirSync(fonts, { recursive: true });
  for (const range of ['0-255', '256-511', '512-767'])
    copyFileSync(join(root, 'maps/dist/fonts', stack, range + '.pbf'), join(fonts, range + '.pbf'));
}
copyFileSync(license, join(target, 'NOTO-LICENSE.txt'));
writeFileSync(
  join(target, 'NOTICE.txt'),
  'Greater Accra basemap snapshot from https://tiles.trotxi.com/ghana.pmtiles\nOpenStreetMap data: https://www.openstreetmap.org/copyright (ODbL)\nOpenMapTiles schema: https://openmaptiles.org/ (CC BY 4.0)\nNoto Sans glyphs: SIL Open Font License 1.1; see NOTO-LICENSE.txt.\nStyles: generated from maps/build-styles.mjs.\nThis is reference geography, not live trip data or turn-by-turn navigation.\n',
);
const files = {};
function inventory(directory, prefix = '') {
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (entry.name === 'manifest.json') continue;
    const relative = prefix + entry.name;
    if (entry.isDirectory()) inventory(join(directory, entry.name), relative + '/');
    else {
      const data = readFileSync(join(directory, entry.name));
      files[relative] = {
        bytes: data.length,
        sha256: createHash('sha256').update(data).digest('hex'),
      };
    }
  }
}
inventory(target);
const manifest = {
  schemaVersion: 1,
  name: 'Greater Accra',
  bounds,
  minZoom: bytes[100],
  maxZoom: bytes[101],
  attribution: '© OpenStreetMap contributors · © OpenMapTiles',
  source: {
    url: 'https://tiles.trotxi.com/ghana.pmtiles',
    sha256: '55976b20f927d1bd667b2f2a715ca476c7b753cc0ca3ba32775878280e70ee53',
    extractor: 'go-pmtiles 1.31.2',
  },
  files,
};
manifest.bundleId = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
writeFileSync(join(target, 'manifest.json'), await json(manifest));
console.log(
  `Prepared ${Object.keys(files).length} offline files, ${bytes.length} map bytes, bundle ${manifest.bundleId}`,
);

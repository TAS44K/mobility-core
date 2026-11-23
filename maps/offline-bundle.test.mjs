import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const base = join(root, 'apps/trotxi_driver/assets/maps/greater-accra');
const manifest = JSON.parse(readFileSync(join(base, 'manifest.json')));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('committed offline snapshot is complete and versioned by its contents', () => {
  const { bundleId, ...identity } = manifest;
  assert.equal(bundleId, hash(JSON.stringify(identity)));
  assert.deepEqual(manifest.bounds, [-0.65, 5.35, 0.25, 6.05]);
  const actual = [];
  function inventory(directory, prefix = '') {
    for (const e of readdirSync(directory, { withFileTypes: true })) {
      const name = prefix + e.name;
      if (e.isDirectory()) inventory(join(directory, e.name), name + '/');
      else if (name !== 'manifest.json') actual.push(name);
    }
  }
  inventory(base);
  assert.deepEqual(actual.sort(), Object.keys(manifest.files).sort());
  for (const [path, spec] of Object.entries(manifest.files)) {
    const bytes = readFileSync(join(base, path));
    assert.equal(bytes.length, spec.bytes, path);
    assert.equal(hash(bytes), spec.sha256, path);
  }
  const archive = readFileSync(join(base, 'basemap.pmtiles'));
  assert.equal(archive.subarray(0, 7).toString(), 'PMTiles');
  assert.equal(archive[7], 3);
  assert.equal(archive[99], 1, 'MVT vector tiles');
  assert.equal(archive[101], 14);
  assert.equal(archive.readBigUInt64LE(56) + archive.readBigUInt64LE(64), BigInt(archive.length));
  assert.deepEqual(
    [102, 106, 110, 114].map((n) => archive.readInt32LE(n) / 1e7),
    manifest.bounds,
  );
  assert.ok(archive.readBigUInt64LE(80) > 1000n, 'Substantial tile coverage, not an empty fixture');
  assert.ok(readFileSync(join(base, 'NOTO-LICENSE.txt'), 'utf8').includes('SIL OPEN FONT LICENSE'));
});

for (const theme of ['light', 'dark'])
  test(`offline ${theme} style matches the shared design without network dependencies`, () => {
    const online = JSON.parse(readFileSync(join(root, 'maps/dist', `style.${theme}.json`)));
    const offline = JSON.parse(readFileSync(join(base, `style.${theme}.json`)));
    online.sources.openmaptiles.url = 'pmtiles://basemap.pmtiles';
    online.glyphs = 'fonts/{fontstack}/{range}.pbf';
    assert.deepEqual(
      offline,
      online,
      'Rebuild the offline styles after changing the shared design',
    );
    assert.equal(offline.sprite, undefined);
    assert.deepEqual(Object.keys(offline.sources), ['openmaptiles']);
    for (const layer of offline.layers)
      for (const font of layer.layout?.['text-font'] ?? []) {
        for (const range of ['0-255', '256-511', '512-767'])
          assert.ok(manifest.files[`fonts/${font}/${range}.pbf`]);
      }
    assert.match(manifest.attribution, /OpenStreetMap/);
    assert.match(manifest.attribution, /OpenMapTiles/);
  });

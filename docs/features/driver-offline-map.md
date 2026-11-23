# Driver offline basemap

The driver app bundles a Greater Accra snapshot of Trotxi's existing Ghana
OpenMapTiles archive. It adds about 18 MB of tile data plus the two styles and
Noto Sans glyphs. No map download or account is required at runtime.

Coverage is west -0.65, south 5.35, east 0.25, north 6.05, through zoom 14 with
normal vector overzoom above that. This includes the current Accra corridors.
The exact source archive hash, extraction version, bounds and every bundled
file's hash are recorded in `apps/trotxi_driver/assets/maps/greater-accra/manifest.json`.
This is a geography snapshot, not a claim that upstream data is current.

At startup the driver installs verified assets in its private application-support
folder, then rewrites the style's tile and glyph references to absolute file URIs.
The plugin receives the resolved style as inline JSON, avoiding its Android
asset-name interpretation of file-based style paths.
Existing verified files are reused. Damaged copies are restored from the app's
assets. Old version directories are removed after a successful replacement.
The installed copy uses additional device storage roughly equal to the bundle.

Preparation runs independently of bootstrap and sign-in. A route whose geometry
or stops extend outside the bundled bounds uses the existing online styles.
Storage/asset failures also fall back to online styles without blocking the app.
The commuter app continues to use its configured online map.

The bundle contains only public geography. GPS fixes, rider details, credentials
and trip state are not stored in it. Live location, ETA, trip controls and
boarding retain their existing API, authorization and connectivity requirements.
Driver GPS queueing continues to use original capture timestamps.

## Refresh the snapshot

Use the official [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli) to extract
from a reviewed copy of the public Ghana archive. Do not download during builds.
The current source SHA-256 is recorded in the bundle manifest. Review the source
provenance field in the generator when updating the upstream archive.

```sh
pmtiles extract ghana.pmtiles greater-accra.pmtiles --bbox=-0.65,5.35,0.25,6.05 --maxzoom=14
pmtiles verify greater-accra.pmtiles
node maps/build-driver-offline.mjs /absolute/greater-accra.pmtiles maps/node_modules/@fontsource/noto-sans/LICENSE
pnpm --filter @trotxi/maps test:coverage
```

Commit the generated assets together. CI checks hashes, PMTiles coverage,
style parity and the bundled font ranges. OpenStreetMap/OpenMapTiles attribution
remains visible; the bundle includes the Noto Sans license.

MapLibre Native requires a fully specified
[`pmtiles://file://` source](https://maplibre.org/maplibre-native/android/examples/data/PMTiles/).
The pinned Flutter plugin resolves Android Native 13.5.0 and iOS Native 6.28.0,
both of which support PMTiles. The loader supplies absolute paths and does not
use an HTTP server, a port, or a new network permission.

## Native acceptance

From `apps/trotxi_driver`:

```sh
flutter drive --driver=test_driver/offline_map_driver.dart --target=integration_test/offline_map_test.dart -d DEVICE_ID --dart-define-from-file=config/staging.json
```

The native test queries actual rendered roads and label features in both themes
and saves native screenshots and feature counts in
`release-artifacts/offline-maps/<platform>/`. Android captures the map SDK view;
iOS captures the application view because its separate snapshotter rejects this
local source. The tested application map itself uses local tiles on both platforms.
A background-only map fails. Android additionally sets native MapLibre networking
off for the test and restores it afterward. That connectivity override is not
implemented by this plugin on iOS; its test verifies native rendering with local
file resources. Physical-device flight-mode and storage-pressure acceptance
remain part of release testing. The native test is an explicit device check;
ordinary CI also runs asset integrity and loader/fallback tests without a device.

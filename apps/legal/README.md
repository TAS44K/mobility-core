# Trotxi public legal site

Cloudflare Pages project: `trotxi-legal`.
Public origin: `https://legal.trotxi.com`.
The company homepage remains at `https://www.trotxi.com`.

## Build and publish

Run `node apps/legal/build.mjs` from the repository. It copies only the reviewed
legal HTML, shared stylesheet and wordmarks from `apps/ops/public`, then adds
this site's index, real 404 page, security headers, robots file and sitemap.
The output is `release-artifacts/trotxi-legal-site`. The script refuses an output
directory containing unexpected files. It does not read application configuration,
credentials, support requests or customer data.

Upload that output directory to the existing Pages project, or use an authorised
Wrangler session with `wrangler pages deploy release-artifacts/trotxi-legal-site
--project-name trotxi-legal --branch main`. Keep this as a static deployment;
there is no Worker function, form handler or new email sender.

The `Cache-Control: no-transform` response directive prevents Cloudflare Email
Address Obfuscation from replacing the public contact and deletion mail links
with JavaScript-dependent placeholders. Keep the restrictive script-free CSP;
do not enable scripts merely to decode those addresses. This directive applies
to this static site and does not change zone-wide security settings.

Configure `legal.trotxi.com` through the project's Custom domains tab, not by
replacing the root or www website records. The account and domain remain owned
by TROTXI. This project uses the existing free Pages hosting.

## Public paths

- `/terms`
- `/driver-terms`
- `/privacy` (including `#drivers` and `#choices`)
- `/delete-account` (including `#contact`)
- `/terms-2026-10-14.html` for the previous Rider Terms
- `/sitemap.xml`

Cloudflare serves `.html` files at clean URLs and redirects their `.html` and
trailing-slash variants. The historical Terms are preserved byte for byte and
marked `noindex, follow` through `_headers`. `404.html` prevents unknown paths
from becoming a successful SPA page.

After publishing, verify page titles and contents, the stylesheet and wordmarks,
mail links, the sitemap and missing-page responses over HTTPS. Check the custom
domain as well as the Pages preview. Publishing these pages does not activate a
new acceptance version in the API, rebuild installed apps, update store-console
links, change the main site's footer or verify incoming privacy-mail delivery.
Those are separate actions. Coordinate the API Terms version with the approved
published text as described in `docs/runbooks/public-privacy-pages.md`.

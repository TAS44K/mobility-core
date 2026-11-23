import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const output = new URL('../../release-artifacts/trotxi-legal-site/', import.meta.url);
await mkdir(output, { recursive: true });
const files = [
  'terms.html',
  'driver-terms.html',
  'privacy.html',
  'delete-account.html',
  'terms-2026-10-14.html',
  'legal.css',
  'trotxi-wordmark-light.png',
  'trotxi-wordmark-dark.png',
];
for (const name of files) {
  const source = new URL(`../ops/public/${name}`, import.meta.url);
  await copyFile(source, new URL(name, output));
}
for (const name of ['index.html', '404.html', '_headers']) {
  await copyFile(new URL(name, import.meta.url), new URL(name, output));
}
const expected = [
  ...files,
  'index.html',
  '404.html',
  '_headers',
  'robots.txt',
  'sitemap.xml',
].sort();
const pages = ['', 'terms', 'driver-terms', 'privacy', 'delete-account'];
await writeFile(
  new URL('sitemap.xml', output),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((path) => `  <url><loc>https://legal.trotxi.com/${path}</loc></url>`).join('\n')}\n</urlset>\n`,
);
await writeFile(
  new URL('robots.txt', output),
  'User-agent: *\nAllow: /\nSitemap: https://legal.trotxi.com/sitemap.xml\n',
);
const actual = (await readdir(output)).sort();
if (JSON.stringify(actual) !== JSON.stringify(expected))
  throw new Error('Unexpected files in legal publication directory.');
for (const name of pages.slice(1)) {
  const html = await readFile(new URL(`${name}.html`, output), 'utf8');
  if (!html.includes(`href="https://legal.trotxi.com/${name}"`))
    throw new Error(`Wrong canonical for ${name}`);
}
console.log(`Prepared ${actual.length} static public files at ${fileURLToPath(output)}`);

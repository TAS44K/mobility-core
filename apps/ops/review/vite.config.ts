import { planningIndexes } from '../planning-index-plugin';
import { openingScreen } from '../opening-plugin';
import { accraReference } from '../accra-reference-plugin';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(root, 'dist');
const revision = process.env.VITE_OPS_REVIEW_REVISION || '';
if (revision && !/^[\da-f]{40}$/.test(revision))
  throw new Error('Expected a full Git commit for the branch preview.');
const reviewResources: Plugin = {
  name: 'ops-review-resources',
  writeBundle() {
    const gallery = resolve(output, 'review/access');
    cpSync(resolve(root, 'access'), gallery, { recursive: true });
    const entry = readFileSync(resolve(output, 'index.html'), 'utf8').replaceAll(
      /((?:src|href)=")\.\/assets\//g,
      '$1/assets/',
    );
    mkdirSync(resolve(gallery, 'live'), { recursive: true });
    for (const screen of ['sign-in', 'splash']) {
      writeFileSync(resolve(gallery, 'live', screen + '.html'), entry);
      for (const device of ['phone', 'desktop']) {
        mkdirSync(resolve(gallery, device), { recursive: true });
        cpSync(resolve(gallery, 'index.html'), resolve(gallery, device, screen + '.html'));
      }
    }
    for (const dir of ['figma', 'licenses', 'opening-theme.js'])
      cpSync(resolve(root, '../public', dir), resolve(output, dir), { recursive: true });
  },
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'build.json',
      source: JSON.stringify({ branch: 'preview/ops-ui', revision }),
    });
  },
};
export default defineConfig({
  root,
  base: './',
  publicDir: false,
  plugins: [openingScreen(), react(), accraReference(), planningIndexes(), reviewResources],
  define: {
    'import.meta.env.VITE_OPS_REVIEW_REVISION': JSON.stringify(revision),
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(''),
  },
  resolve: {
    alias: [{ find: /^\.\.\/auth\/AuthContext$/, replacement: resolve(root, 'session.ts') }],
  },
  build: { outDir: output, emptyOutDir: true, sourcemap: false },
});

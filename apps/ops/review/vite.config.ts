import { openingScreen } from '../opening-plugin';
import { accraReference } from '../accra-reference-plugin';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { cpSync } from 'node:fs';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = resolve(root, 'dist');
const revision = process.env.VITE_OPS_REVIEW_REVISION || '';
if (revision && !/^[\da-f]{40}$/.test(revision))
  throw new Error('Expected a full Git commit for the branch preview.');
const reviewResources: Plugin = {
  name: 'ops-review-resources',
  writeBundle() {
    for (const dir of ['figma', 'licenses'])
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
  plugins: [openingScreen(), react(), accraReference(), reviewResources],
  define: {
    'import.meta.env.VITE_OPS_REVIEW_REVISION': JSON.stringify(revision),
    'import.meta.env.VITE_API_BASE_URL': JSON.stringify(''),
  },
  resolve: {
    alias: [{ find: /^\.\.\/auth\/AuthContext$/, replacement: resolve(root, 'session.ts') }],
  },
  build: { outDir: output, emptyOutDir: true, sourcemap: false },
});

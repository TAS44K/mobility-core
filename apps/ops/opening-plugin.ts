import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoutekeeperSplash } from './src/components/RoutekeeperSplash';
import type { Plugin } from 'vite';
import { openingLabel, sharedTripLabel, spokes } from './src/components/opening-mark';

// Inline the first paint so the workspace name and saved appearance are available before the app downloads.
export function openingScreen(): Plugin {
  const marks = spokes
    .map(
      (s) =>
        `<rect x="44" y="2" width="12" height="25" rx="6" transform="rotate(${s.rotation} 50 50)" opacity="${s.opacity}" style="animation-delay:${s.delay}"/>`,
    )
    .join('');
  return {
    name: 'routekeeper-first-paint',
    transformIndexHtml(html) {
      const splash = renderToStaticMarkup(createElement(RoutekeeperSplash));
      const splashStyles = readFileSync(
        new URL('./src/components/routekeeper-splash.css', import.meta.url),
        'utf8',
      );
      const firstPaint = `${splash}<main role="status" class="ops-opening ops-shared-start"><svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">${marks}</svg><span class="ops-opening-name">${openingLabel}</span><span class="shared-opening-name">${sharedTripLabel}</span></main>`;
      return {
        html: html.replace('<div id="root"></div>', '<div id="root">' + firstPaint + '</div>'),
        tags: [
          {
            tag: 'style',
            injectTo: 'head-prepend',
            children: `
            ${splashStyles}
            .ops-opening{position:fixed;inset:0;z-index:100;display:grid;place-content:center;justify-items:center;gap:20px;margin:0;padding:16px;text-align:center;background:#f4efe3;color:#6b636e;font:14px/1.5 Poppins,system-ui,sans-serif}
            html[data-ops-opening=dark] .ops-opening,[data-theme=dark] .ops-opening{background:#2d2839;color:#d1c8d8;color-scheme:dark}
            .ops-opening svg{width:80px;height:80px;fill:currentColor}.ops-opening rect{animation:rk-opening-fade 1.2s linear infinite}
            .ops-opening .shared-opening-name,html[data-shared-trip] .ops-opening-name{display:none}html[data-shared-trip] .shared-opening-name{display:inline}
            @keyframes rk-opening-fade{0%{opacity:1}90%,100%{opacity:.14}}@media(prefers-reduced-motion:reduce){.ops-opening rect{animation:none}}`,
          },
          {
            tag: 'script',
            injectTo: 'head-prepend',
            children: `try{if(localStorage.getItem('trotxi-ops-appearance')==='dark')document.documentElement.dataset.opsOpening='dark'}catch{}if(location.pathname.replace(/\\/$/,'')==='/shared-trip')document.documentElement.dataset.sharedTrip=''`,
          },
        ],
      };
    },
  };
}

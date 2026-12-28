import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Plugin } from 'vite';
import { OpeningScreen } from './src/components/OpeningScreen';

// Reuse the React loader before the app downloads, including on deep links.
export function openingScreen(): Plugin {
  return {
    name: 'routekeeper-first-paint',
    transformIndexHtml(html) {
      const firstPaint = renderToStaticMarkup(createElement(OpeningScreen, { label: 'Loading…' }));
      return {
        html: html.replace('<div id="root"></div>', '<div id="root">' + firstPaint + '</div>'),
        tags: [
          {
            tag: 'style',
            injectTo: 'head-prepend',
            children: `
            .ops-opening{position:fixed;inset:0;z-index:100;display:grid;place-items:center;margin:0;background:#f6f1e5;color:#6b636e}
            html[data-ops-opening=dark] .ops-opening:not([data-theme=light] *),[data-theme=dark] .ops-opening{background:#17151b;color:#d1c8d8;color-scheme:dark}
            .ops-opening svg{width:clamp(48px,8vmin,80px);aspect-ratio:1;fill:currentColor}
            .ops-opening rect{animation:rk-opening-fade 1.2s linear infinite}
            @keyframes rk-opening-fade{0%{opacity:1}90%,100%{opacity:.14}}
            @media(prefers-reduced-motion:reduce){.ops-opening rect{animation:none}}`,
          },
          {
            tag: 'script',
            injectTo: 'head-prepend',
            attrs: { src: '/opening-theme.js' },
          },
        ],
      };
    },
  };
}

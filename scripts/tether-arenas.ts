import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Keep the Studio entry points identical on the hub and in the standalone build. */
export function tetherArenas(root: string): Plugin {
  return {
    name: 'studio-tether-arenas',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (ctx.filename !== resolve(root, 'editor.html')) return html;
        return html.replace('</body>', '<script type="module" src="../studio/arenas/editor.ts"></script></body>');
      },
    },
  };
}

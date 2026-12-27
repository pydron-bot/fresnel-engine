import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Keep the Studio entry points identical on the hub and in the standalone build. */
export function tetherArenas(root: string): Plugin {
  return {
    name: 'studio-tether-arenas',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const editor = ctx.filename === resolve(root, 'editor.html');
        if (!editor && ctx.filename !== resolve(root, 'index.html')) return html;
        const script = (entry: string) =>
          '<script type="module" src="../studio/arenas/' + entry + '.ts"></script>';
        const page = html.replace('</head>', script('boot') + '</head>');
        return editor ? page.replace('</body>', script('editor') + '</body>') : page;
      },
    },
  };
}

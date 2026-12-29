import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { legacyFragmentsPlugin } from './build/legacy-fragments.mjs';
import { devLegacyAssetsPlugin } from './build/dev-legacy-assets.mjs';

/**
 * dev 模式移除 meta CSP：Vite HMR 与 @vitejs/plugin-react 的 React Refresh preamble 需要
 * 内联脚本与 ws: 连接；生产构建保留 web/index.html 中的严格 CSP（script-src 'self' + 主题脚本 sha256）。
 */
function devCspPlugin() {
  return {
    name: 'tatabox-dev-csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!ctx.server) return html;
        return html.replace(
          /<meta http-equiv="Content-Security-Policy"[\s\S]*?>/i,
          '<!-- dev 模式：已临时移除 meta CSP（Vite HMR 需要内联 preamble 与 ws:）；生产构建保留严格 CSP -->'
        );
      }
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    legacyFragmentsPlugin(),
    devLegacyAssetsPlugin(),
    devCspPlugin()
  ],
  server: {
    port: 5173,
    strictPort: false
  },
  build: {
    outDir: '../react-dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]'
      }
    }
  }
});

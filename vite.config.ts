import { execSync } from 'node:child_process';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * build.json next to index.html: the commit a build came from. scripts/verify-live.mjs compares it
 * with what a deployment says it runs before comparing every served file with this build.
 */
function buildInfo(build: 'web' | 'ipfs'): Plugin {
  let sha = process.env.GITHUB_SHA ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      sha = 'unknown';
    }
  }
  return {
    name: 'coffee-build-info',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ sha, build }) + '\n' });
    },
  };
}

export default defineConfig(({ mode }) => {
  // `vite build --mode ipfs`: relative asset URLs and hash routing, for hosts with no server to
  // rewrite deep links (an IPFS gateway).
  const ipfs = mode === 'ipfs';
  return {
    base: ipfs ? './' : '/',
    plugins: [react(), tailwindcss(), buildInfo(ipfs ? 'ipfs' : 'web')],
    server: { port: 5313, strictPort: true },
    preview: { port: 5313, strictPort: true },
    define: ipfs ? { 'import.meta.env.VITE_ROUTER': JSON.stringify('hash') } : {},
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '@shared': path.resolve(__dirname, './shared'),
      },
    },
    build: {
      target: 'es2022',
      outDir: ipfs ? 'dist-ipfs' : 'dist',
      emptyOutDir: true,
      rollupOptions: {
        output: {
          minifyInternalExports: false,
          manualChunks(id) {
            if (/\/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom)\//.test(id)) return 'react';
          },
        },
      },
    },
    // arm-bindings finds its WebAssembly with new URL('…/index_bg.wasm', import.meta.url):
    // pre-bundling it would break that path in dev, so it is served as is.
    optimizeDeps: { exclude: ['@anomaorg/arm-bindings'] },
  };
});

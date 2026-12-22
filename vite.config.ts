import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname || '.', '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'three',
        'three/addons/environments/RoomEnvironment.js',
        'lucide-react',
        'canvas-confetti',
      ],
    },
    build: {
      // three.js core alone is ~574 kB minified (~144 kB gzip); all app chunks stay < 500 kB
      chunkSizeWarningLimit: 600,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'three-vendor', test: /node_modules[\\/]three[\\/]/ },
              { name: 'react-vendor', test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
              { name: 'icons-vendor', test: /node_modules[\\/]lucide-react[\\/]/ },
            ],
          },
        },
      },
    },
    server: {
      // Replaces Vite's defaults, so they are repeated here: dotfiles and local state stores must never be served.
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.masoi*', '**/.accounts_db*', '**/.session_secret', '**/.dev.vars', '**/.wrangler/**', '**/*snapshot*', '**/*state_db*', '**/*accounts_db*'] },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // One socket port per app port: Vite opens it even with HMR off, and two dev servers on its default 24678
      // make each other's pages log connection errors.
      ws: { port: 20_000 + (Number(process.env.PORT) || 3000) },
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : { ignored: ['**/playwright-report/**', '**/test-results/**'] },
    },
  };
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Vite config for the Electron renderer.
export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    'process.env': {}
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5180,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/[/\\]node_modules[/\\](react|react-dom|framer-motion)[/\\]/.test(id)) return 'vendor';
          if (/[/\\]node_modules[/\\](lucide-react|@radix-ui[/\\]react-dialog|@radix-ui[/\\]react-toast)[/\\]/.test(id)) return 'ui';
          if (/[/\\]node_modules[/\\](react-markdown|remark-gfm)[/\\]/.test(id)) return 'markdown';
          if (/[/\\]node_modules[/\\](remark-math|rehype-katex|katex)[/\\]/.test(id)) return 'markdownMath';
          return undefined;
        },
      },
    },
  },
});

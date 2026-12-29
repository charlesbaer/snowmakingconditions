import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures dist/ works identically on GitHub Pages subpaths and root static hosts.
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
  },
});

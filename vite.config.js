import { defineConfig } from 'vite';

// Relative asset paths so the build works at any GitHub Pages sub-path (/<repo>/).
export default defineConfig({
  base: './',
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative asset paths, so the same build works at
  // bell-kevin.github.io/ten-thousand/ or at a domain's root.
  base: './',
});

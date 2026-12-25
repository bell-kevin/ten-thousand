import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** One id per build, so an open page can tell when a newer version is live. */
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const BUILD_ID = env.GITHUB_SHA?.slice(0, 12) || new Date().toISOString();

/** Writes version.json next to the page; the page compares it with the id built into it. */
function versionFile(): Plugin {
  return {
    name: 'ten-thousand-version',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  // Relative asset paths, so the same build works at
  // bell-kevin.github.io/ten-thousand/ or at a domain's root.
  base: './',
});

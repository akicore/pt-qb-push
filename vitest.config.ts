import path from "node:path";
import { defineConfig } from "vitest/config";
import { vitePluginGenerateSiteIndex } from "./vite/plugin/generateSiteIndex.mjs";

export default defineConfig({
  plugins: [vitePluginGenerateSiteIndex()],
  define: {
    __BROWSER__: JSON.stringify("chrome"),
    __EXT_VERSION__: JSON.stringify("1.0.0"),
    __BUILD_TAG__: JSON.stringify("test"),
    __RESOURCE_SITE_ICONS__: JSON.stringify([]),
  },
  resolve: {
    alias: [
      { find: /^(node:)?path$/, replacement: path.resolve(import.meta.dirname, "src/extends/shims/path.ts") },
      { find: "~", replacement: path.resolve(import.meta.dirname, "src") },
      { find: "@", replacement: path.resolve(import.meta.dirname, "src/entries") },
      { find: "@ptd", replacement: path.resolve(import.meta.dirname, "src/packages") },
    ],
  },
  test: {
    environment: "node",
  },
});

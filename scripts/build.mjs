import fs from "node:fs";
import path from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { zipSync } from "fflate";
import { vitePluginGenerateSiteIndex } from "../vite/plugin/generateSiteIndex.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "dist-chrome");
const RELEASE_DIR = path.join(ROOT, "release");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const shouldZip = process.argv.includes("--zip");

const sharedAlias = [
  { find: /^(node:)?path$/, replacement: path.join(ROOT, "src/extends/shims/path.ts") },
  { find: "~", replacement: path.join(ROOT, "src") },
  { find: "@", replacement: path.join(ROOT, "src/entries") },
  { find: "@ptd", replacement: path.join(ROOT, "src/packages") },
];

const now = new Date();
const pad2 = (n) => String(n).padStart(2, "0");
const buildTag = `${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}`;

const sharedDefine = {
  __BROWSER__: JSON.stringify("chrome"),
  __EXT_VERSION__: JSON.stringify(pkg.version),
  __BUILD_TAG__: JSON.stringify(buildTag),
  __RESOURCE_SITE_ICONS__: JSON.stringify([]),
};

function collectFilesRecursive(dir, baseDir = dir) {
  const entries = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      Object.assign(entries, collectFilesRecursive(full, baseDir));
    } else {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      entries[rel] = new Uint8Array(fs.readFileSync(full));
    }
  }
  return entries;
}

async function run() {
  console.log(`[build] Cleaning ${OUT_DIR}...`);
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Multi-page HTML entries (popup, options, offscreen) + dynamic cs-app ESM entry
  console.log("[build] Step 1/3: Building UI pages, offscreen worker & content-script app...");
  await build({
    configFile: false,
    root: ROOT,
    base: "./",
    publicDir: path.join(ROOT, "public"),
    define: sharedDefine,
    resolve: { alias: sharedAlias },
    plugins: [vitePluginGenerateSiteIndex(), tailwindcss(), react()],
    build: {
      outDir: OUT_DIR,
      emptyOutDir: false,
      target: "es2023",
      modulePreload: false,
      rollupOptions: {
        preserveEntrySignatures: "strict",
        input: {
          popup: path.join(ROOT, "popup.html"),
          options: path.join(ROOT, "options.html"),
          offscreen: path.join(ROOT, "offscreen.html"),
          "cs-app": path.join(ROOT, "src/entries/content-script/app/init.tsx"),
        },
        output: {
          format: "es",
          entryFileNames: (chunk) => {
            if (chunk.name === "cs-app") return "assets/cs-app.js";
            return "assets/[name]-[hash].js";
          },
          chunkFileNames: (chunk) => {
            const id = chunk.facadeModuleId || chunk.moduleIds.at(-1) || "";
            if (/[\\/]src[\\/]packages[\\/]site[\\/]/.test(id)) {
              const rel = id
                .replace(/^.+?[\\/]src[\\/]packages[\\/]site[\\/]/, "")
                .replace(/\.[^.]+$/, "")
                .replace(/\\/g, "/");
              return `vendor/site/${rel}-[hash].js`;
            }
            return "assets/[name]-[hash].js";
          },
          assetFileNames: "assets/[name]-[hash][extname]",
        },
      },
    },
  });

  // 2. Background Service Worker (ESM)
  console.log("[build] Step 2/3: Building Chrome MV3 Service Worker...");
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    define: sharedDefine,
    resolve: { alias: sharedAlias },
    plugins: [vitePluginGenerateSiteIndex()],
    build: {
      outDir: OUT_DIR,
      emptyOutDir: false,
      target: "es2023",
      lib: {
        entry: path.join(ROOT, "src/entries/background/main.ts"),
        formats: ["es"],
        fileName: () => "background.js",
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 3. Content Script Lightweight Loader (IIFE)
  console.log("[build] Step 3/3: Building lightweight content-script loader...");
  await build({
    configFile: false,
    root: ROOT,
    publicDir: false,
    define: sharedDefine,
    resolve: { alias: sharedAlias },
    build: {
      outDir: OUT_DIR,
      emptyOutDir: false,
      target: "es2023",
      lib: {
        entry: path.join(ROOT, "src/entries/content-script/loader.ts"),
        name: "PTQBPushLoader",
        formats: ["iife"],
        fileName: () => "content-loader.js",
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // Sync package version into dist-chrome/manifest.json
  const manifestPath = path.join(OUT_DIR, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.version = pkg.version;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  console.log(`[build] Chrome extension ready at: ${OUT_DIR}`);

  if (shouldZip) {
    fs.mkdirSync(RELEASE_DIR, { recursive: true });
    const zipName = `${pkg.name}-v${pkg.version}-chrome.zip`;
    const zipPath = path.join(RELEASE_DIR, zipName);
    const files = collectFilesRecursive(OUT_DIR);
    const zipped = zipSync(files, { level: 9 });
    fs.writeFileSync(zipPath, zipped);
    const kb = (zipped.byteLength / 1024).toFixed(1);
    console.log(`[zip] Packaged ${zipPath} (${kb} KB, ${Object.keys(files).length} files)`);
  }
}

run().catch((err) => {
  console.error("[build] Failed:", err);
  process.exit(1);
});

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

const VIRTUAL_MODULE_ID = "virtual:site-metadata-index";
const RESOLVED_VIRTUAL_MODULE_ID = "\0" + VIRTUAL_MODULE_ID;
const INDEX_FORMAT_VERSION = 2;

const SITE_PACKAGE_DIR = path.join("src", "packages", "site");
const CACHE_FILE = path.join(".cache", "site-metadata-index.json");
const BUILD_WORK_DIR = path.join(".cache", "site-metadata-index-build");

function collectSourceFiles(root) {
  const files = [];
  for (const subDir of ["definitions", "schemas"]) {
    const dir = path.join(root, SITE_PACKAGE_DIR, subDir);
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith(".ts")) files.push(path.join(dir, name));
    }
  }
  files.push(path.join(root, SITE_PACKAGE_DIR, "utils", "metadataIndex.ts"));
  files.push(path.join(root, SITE_PACKAGE_DIR, "utils", "helper.ts"));
  files.push(path.join(root, SITE_PACKAGE_DIR, "types", "metadataIndex.ts"));
  return files.sort();
}

function computeSourceHash(root) {
  const hash = crypto.createHash("sha256");
  hash.update(`v${INDEX_FORMAT_VERSION}`);
  for (const file of collectSourceFiles(root)) {
    hash.update(path.relative(root, file).replace(/\\/g, "/"));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest("hex").slice(0, 32);
}

function installBrowserStubs() {
  const noop = () => {};
  const createElement = (tag = "div") => {
    const node = {
      nodeType: 1,
      nodeName: tag.toUpperCase(),
      tagName: tag.toUpperCase(),
      style: {},
      dataset: {},
      attributes: {},
      childNodes: [],
      parentNode: null,
      innerHTML: "",
      setAttribute: noop,
      removeAttribute: noop,
      getAttribute: () => null,
      hasAttribute: () => false,
      appendChild: (child) => (child.parentNode = node),
      removeChild: noop,
      insertBefore: noop,
      cloneNode: () => createElement(tag),
      compareDocumentPosition: () => 0,
      contains: () => false,
      getElementsByTagName: () => [],
      getElementsByClassName: () => [],
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: noop,
      removeEventListener: noop,
      matches: () => false,
      getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
    };
    return node;
  };

  const htmlElement = createElement("html");
  const documentStub = {
    ...createElement("#document"),
    nodeType: 9,
    documentElement: htmlElement,
    head: htmlElement,
    body: createElement("body"),
    createElement,
    createElementNS: (_ns, tag) => createElement(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: text, parentNode: null }),
    createDocumentFragment: () => createElement("#fragment"),
    getElementsByTagName: () => [],
  };
  documentStub.implementation = { createHTMLDocument: () => documentStub };

  const addedKeys = [];
  const stub = (key, value) => {
    if (key in globalThis) return;
    addedKeys.push(key);
    globalThis[key] = value;
  };

  stub("window", globalThis);
  stub("self", globalThis);
  stub("document", documentStub);
  stub("location", {
    href: "chrome-extension://site-index-gen/index.html",
    origin: "chrome-extension://site-index-gen",
  });
  stub("localStorage", { getItem: () => null, setItem: noop, removeItem: noop });
  stub("matchMedia", () => ({ matches: false, addEventListener: noop, removeEventListener: noop }));
  stub("__BROWSER__", "chrome");
  stub("__RESOURCE_SITE_ICONS__", []);

  return () => {
    for (const key of addedKeys) delete globalThis[key];
  };
}

function extractHost(urlStr) {
  try {
    return new URL(urlStr).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function buildActiveSiteHostMap(index) {
  const hostMap = {};
  for (const [siteId, entry] of Object.entries(index)) {
    if (entry.isDead) continue;
    for (const u of entry.urls ?? []) {
      const host = extractHost(u);
      if (host && !hostMap[host]) hostMap[host] = siteId;
    }
  }
  for (const [siteId, entry] of Object.entries(index)) {
    if (entry.isDead) continue;
    for (const u of entry.legacyUrls ?? []) {
      const host = extractHost(u);
      if (host && !hostMap[host]) hostMap[host] = siteId;
    }
  }
  return hostMap;
}

async function generateBundle(config) {
  const root = config.root;
  const workDir = path.join(root, BUILD_WORK_DIR);
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });

  const entryFile = path.join(workDir, "entry.ts");
  const siteIndexPath = path.join(root, SITE_PACKAGE_DIR, "index.ts").replace(/\\/g, "/");
  const pickPath = path.join(root, SITE_PACKAGE_DIR, "utils", "metadataIndex.ts").replace(/\\/g, "/");
  fs.writeFileSync(
    entryFile,
    `import { definitionList, getDefinedSiteMetadata } from ${JSON.stringify(siteIndexPath)};
import { pickSiteMetadataIndexEntry } from ${JSON.stringify(pickPath)};

export async function buildSiteMetadataIndex() {
  const result = {};
  for (const siteId of definitionList) {
    const meta = await getDefinedSiteMetadata(siteId);
    result[siteId] = pickSiteMetadataIndexEntry(meta);
  }
  return result;
}
`,
    "utf8",
  );

  const buildOutput = await build({
    configFile: false,
    root,
    mode: config.mode,
    logLevel: "error",
    publicDir: false,
    define: config.define,
    resolve: { alias: config.resolve.alias },
    build: {
      ssr: true,
      write: false,
      minify: false,
      target: "esnext",
      emptyOutDir: false,
      rollupOptions: {
        input: entryFile,
        output: { format: "es", entryFileNames: "entry.mjs", chunkFileNames: "chunks/[name]-[hash].mjs" },
      },
    },
  });

  const bundle = Array.isArray(buildOutput) ? buildOutput[0] : buildOutput;
  for (const output of bundle.output) {
    const dest = path.join(workDir, output.fileName);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, output.type === "chunk" ? output.code : output.source);
  }

  const restoreStubs = installBrowserStubs();
  try {
    const entryModule = await import(pathToFileURL(path.join(workDir, "entry.mjs")).href);
    const siteMetadataIndex = await entryModule.buildSiteMetadataIndex();
    const activeSiteHostMap = buildActiveSiteHostMap(siteMetadataIndex);
    return { siteMetadataIndex, activeSiteHostMap };
  } finally {
    restoreStubs();
  }
}

function readCached(cacheFile, sourceHash) {
  if (!fs.existsSync(cacheFile)) return undefined;
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
    if (cached?.sourceHash === sourceHash && cached.siteMetadataIndex && cached.activeSiteHostMap) {
      return {
        siteMetadataIndex: cached.siteMetadataIndex,
        activeSiteHostMap: cached.activeSiteHostMap,
      };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

let sharedIndexPromise;
let sharedHash;

export function vitePluginGenerateSiteIndex() {
  let config;

  const loadIndex = () => {
    const sourceHash = computeSourceHash(config.root);
    if (sharedIndexPromise && sharedHash === sourceHash) {
      return sharedIndexPromise;
    }
    sharedHash = sourceHash;
    sharedIndexPromise = (async () => {
      const cacheFile = path.join(config.root, CACHE_FILE);
      const cached = readCached(cacheFile, sourceHash);
      if (cached) return cached;

      const generated = await generateBundle(config);
      try {
        fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify({ sourceHash, ...generated }));
      } catch (error) {
        config.logger.warn(`[site-metadata-index] 缓存写入失败：${String(error)}`);
      }
      return generated;
    })();

    return sharedIndexPromise;
  };

  return {
    name: "vite-plugin-generate-site-index",
    configResolved(resolvedConfig) {
      config = resolvedConfig;
    },
    resolveId(id) {
      if (id === VIRTUAL_MODULE_ID) return RESOLVED_VIRTUAL_MODULE_ID;
      return undefined;
    },
    async load(id) {
      if (id !== RESOLVED_VIRTUAL_MODULE_ID) return undefined;
      const { siteMetadataIndex, activeSiteHostMap } = await loadIndex();
      return [
        `export const siteMetadataIndex = ${JSON.stringify(siteMetadataIndex)};`,
        `export const activeSiteHostMap = ${JSON.stringify(activeSiteHostMap)};`,
      ].join("\n");
    },
  };
}

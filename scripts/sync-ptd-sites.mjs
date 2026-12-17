/**
 * 从上游 PT-depiler (MIT License) 同步最新站点定义与 schema。
 * 保留本项目的定制文件：utils/adapter.ts、utils/metadataIndex.ts、types/metadataIndex.ts、genericSite.ts。
 *
 * 用法：npm run sync:sites
 */
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const TARGET_SITE_DIR = path.join(ROOT, "src", "packages", "site");
const PRESERVE_FILES = [
  "utils/adapter.ts",
  "utils/metadataIndex.ts",
  "types/metadataIndex.ts",
  "genericSite.ts",
];

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ptd-sync-"));
try {
  console.log("[sync:sites] Shallow cloning pt-plugins/PT-depiler...");
  execSync(`git clone --depth 1 https://github.com/pt-plugins/PT-depiler.git "${tmpDir}"`, {
    stdio: "inherit",
  });

  const srcSiteDir = path.join(tmpDir, "src", "packages", "site");
  if (!fs.existsSync(srcSiteDir)) {
    throw new Error("Upstream src/packages/site not found");
  }

  // Backup preserved files
  const backups = new Map();
  for (const rel of PRESERVE_FILES) {
    const full = path.join(TARGET_SITE_DIR, rel);
    if (fs.existsSync(full)) {
      backups.set(rel, fs.readFileSync(full));
    }
  }

  // Replace definitions & schemas cleanly
  for (const dir of ["definitions", "schemas", "types", "utils"]) {
    const srcSub = path.join(srcSiteDir, dir);
    const dstSub = path.join(TARGET_SITE_DIR, dir);
    fs.rmSync(dstSub, { recursive: true, force: true });
    fs.cpSync(srcSub, dstSub, { recursive: true });
  }
  for (const file of ["index.ts", "metadataIndex.ts", "types.ts", "utils.ts"]) {
    fs.copyFileSync(path.join(srcSiteDir, file), path.join(TARGET_SITE_DIR, file));
  }

  // Restore preserved files
  for (const [rel, buf] of backups.entries()) {
    const full = path.join(TARGET_SITE_DIR, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, buf);
  }

  // Clear site index cache
  fs.rmSync(path.join(ROOT, ".cache"), { recursive: true, force: true });
  console.log("[sync:sites] Done! Run `npm run typecheck && npm run build` to verify.");
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

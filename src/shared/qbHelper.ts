import { nanoid } from "nanoid";
import type { QBDirectory, QBDownloader } from "./types.ts";

/**
 * 解析最终推送给 qBittorrent 的标签：
 * 优先级：本次临时覆写标签 > 单目录自定义标签 > QB 级默认标签 > 空
 */
export function resolveEffectiveTag(
  downloader?: Pick<QBDownloader, "defaultTag"> | null,
  directory?: Pick<QBDirectory, "tag"> | null,
  overrideTag?: string,
): string {
  const override = (overrideTag ?? "").trim();
  if (override) return override;

  const dirTag = (directory?.tag ?? "").trim();
  if (dirTag) return dirTag;

  return (downloader?.defaultTag ?? "").trim();
}

export interface BatchParseResult {
  items: QBDirectory[];
  skippedDuplicates: number;
  totalValidLines: number;
}

/**
 * 批量解析多行目录输入（一行一条）：
 * - 纯路径：`/downloads/movies`
 * - 可选使用 `|` 附带字段：`路径 | 别名 | 单独标签 | 分类`（后续字段均可省略）
 * 自动忽略空行并跳过与现有目录路径重复的条目。
 */
export function parseBatchDirectories(rawText: string, existingDirectories: QBDirectory[] = []): BatchParseResult {
  const existingPaths = new Set(existingDirectories.map((d) => d.path.trim()).filter(Boolean));
  const seenInBatch = new Set<string>();
  const items: QBDirectory[] = [];
  let skippedDuplicates = 0;
  let totalValidLines = 0;

  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const parts = line.split("|").map((p) => p.trim());
    const dirPath = parts[0] ?? "";
    if (!dirPath) continue;

    totalValidLines++;
    if (existingPaths.has(dirPath) || seenInBatch.has(dirPath)) {
      skippedDuplicates++;
      continue;
    }

    seenInBatch.add(dirPath);
    items.push({
      id: nanoid(8),
      path: dirPath,
      name: parts[1] ?? "",
      tag: parts[2] ?? "",
      category: parts[3] ?? "",
    });
  }

  return { items, skippedDuplicates, totalValidLines };
}

/**
 * 格式化下拉框中目录选项的显示文本：别名/路径 + 生效标签/分类
 */
export function formatDirectoryOptionLabel(downloader: QBDownloader, dir: QBDirectory): string {
  const alias = dir.name?.trim();
  const path = dir.path?.trim();
  const base = alias && path && alias !== path ? `${alias} (${path})` : alias || path || dir.category?.trim() || "未命名目录";
  const extras: string[] = [];
  const tag = resolveEffectiveTag(downloader, dir);
  if (tag) extras.push(`标签:${tag}`);
  if (dir.category?.trim()) extras.push(`分类:${dir.category.trim()}`);
  return extras.length > 0 ? `${base}  [${extras.join(" | ")}]` : base;
}

/**
 * 为指定 QB 挑选默认选中的目录 ID（空串表示 QB 默认目录）
 */
export function pickDefaultDirectoryId(
  downloader: QBDownloader | null | undefined,
  lastMap?: Record<string, string>,
): string {
  if (!downloader) return "";
  const saved = lastMap?.[downloader.id];
  if (saved === "") return "";
  if (saved && downloader.directories.some((d) => d.id === saved)) {
    return saved;
  }
  return downloader.directories[0]?.id ?? "";
}

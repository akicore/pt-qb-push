import { uniq } from "es-toolkit";
import type { ITorrent, TSite } from "@ptd/site";

export type PageType = "list" | "detail" | "other";

export function detectPageType(site: TSite | null, url: string): PageType {
  if (!site) return "other";
  const metadata = site.metadata;

  let listUrlPatterns: (string | RegExp)[] = [];
  if (metadata.list && metadata.list.length > 0) {
    listUrlPatterns = metadata.list.flatMap((item) => item.urlPattern ?? []).filter(Boolean) as (string | RegExp)[];
  } else {
    listUrlPatterns = uniq([
      ...(metadata.search?.requestConfig?.url ? [metadata.search.requestConfig.url] : []),
      ...(Object.values(metadata.searchEntry ?? {}).map((entry) => entry?.requestConfig?.url) ?? []),
    ]).filter(Boolean) as (string | RegExp)[];
  }

  const excludeListUrlPatterns = (
    metadata.list?.flatMap((item) => item.excludeUrlPattern ?? []).filter(Boolean) ?? []
  ) as (string | RegExp)[];

  const matchPattern = (pattern: string | RegExp) =>
    pattern instanceof RegExp ? pattern.test(url) : new RegExp(pattern, "i").test(url);

  if (listUrlPatterns.some(matchPattern) && !excludeListUrlPatterns.some(matchPattern)) {
    return "list";
  }

  const detailUrlPatterns = (metadata.detail?.urlPattern ?? []) as (string | RegExp)[];
  if (detailUrlPatterns.some(matchPattern)) {
    return "detail";
  }

  return "other";
}

export function formatBytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "-";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export function formatTimestamp(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return "-";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "-";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function isFreeTorrent(t: ITorrent): boolean {
  if (typeof t.downloadVolumeFactor === "number" && t.downloadVolumeFactor === 0) return true;
  return (t.tags ?? []).some((tag) => /free/i.test(tag.name));
}

export function extractIdFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr, window.location.href);
    for (const key of ["id", "tid", "torrent_id", "torrentId", "hash", "hash_id"]) {
      const v = u.searchParams.get(key);
      if (v) return v;
    }
    const m = u.pathname.match(/\/(\d+)(?:\/|$)/);
    if (m) return m[1];
  } catch {
    // ignore
  }
  return "";
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

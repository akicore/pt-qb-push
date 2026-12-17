import Sizzle from "sizzle";
import type { ITorrent, TSchemaMetadataListSelectors, TSite } from "@ptd/site";

export const INLINE_CONTROL_ATTR = "data-ptqb-inline-root";
export const INLINE_STYLE_ID = "pt-qb-push-inline-style";

export interface MatchedListRow {
  key: string;
  torrent: ITorrent;
  rowEl: Element;
  anchorEl: HTMLElement;
  placement: "before" | "prepend";
}

const VOLATILE_QUERY_KEYS = new Set(["hit", "dllist", "cmtpage", "page", "from", "ref"]);

export function getTorrentKey(t: Partial<ITorrent>, idx?: number): string {
  const idPart = t.id !== undefined && t.id !== null && String(t.id).trim() !== "" ? String(t.id).trim() : "";
  if (idPart) return `id:${idPart}`;
  const urlPart = (t.url || "").trim();
  if (urlPart) return `url:${urlPart}`;
  const linkPart = (t.link || "").trim();
  if (linkPart) return `link:${linkPart}`;
  return `idx:${idx ?? 0}`;
}

/**
 * 克隆文档并剥离扩展自身注入的行内控件与宿主容器，避免干扰站点解析器的 DOM 查询。
 */
export function cloneCleanDocument(doc: Document): Document {
  const cloned = doc.cloneNode(true) as Document;
  cloned.querySelectorAll(`[${INLINE_CONTROL_ATTR}], #pt-qb-push-shadow-host, #${INLINE_STYLE_ID}`).forEach((el) => {
    el.remove();
  });
  return cloned;
}

export function normalizeComparableUrl(rawUrl: string | undefined, baseUrl: string): string {
  if (!rawUrl) return "";
  const trimmed = rawUrl.trim();
  if (!trimmed || /^javascript:/i.test(trimmed) || trimmed === "#") return "";
  if (trimmed.startsWith("magnet:")) return trimmed;
  try {
    const u = new URL(trimmed, baseUrl);
    u.hash = "";
    const kept = new URLSearchParams();
    const entries = Array.from(u.searchParams.entries())
      .filter(([k]) => !VOLATILE_QUERY_KEYS.has(k.toLowerCase()))
      .sort(([a], [b]) => a.localeCompare(b));
    for (const [k, v] of entries) {
      kept.append(k, v);
    }
    const qs = kept.toString();
    const pathname = u.pathname.replace(/\/+$/, "") || "/";
    return `${u.origin}${pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return trimmed;
  }
}

export function resolveEffectiveListSelectors(site: TSite, pageUrl: string): TSchemaMetadataListSelectors {
  let selectors: TSchemaMetadataListSelectors = { ...(site.metadata.search?.selectors ?? {}) };

  for (const list of site.metadata.list ?? []) {
    const { urlPattern = [], selectors: listSelectors = {}, mergeSearchSelectors = true } = list;
    const matched = urlPattern.some((pattern) =>
      pattern instanceof RegExp ? pattern.test(pageUrl) : new RegExp(pattern, "i").test(pageUrl),
    );
    if (matched) {
      selectors = { ...(mergeSearchSelectors ? selectors : {}), ...listSelectors };
      break;
    }
  }

  return selectors;
}

function queryElementsSafe(selector: string, context: Document | Element): Element[] {
  try {
    return Sizzle(selector, context) as Element[];
  } catch {
    try {
      return Array.from(context.querySelectorAll(selector));
    } catch {
      return [];
    }
  }
}

function findRowsBySelectors(
  selectors: string | string[] | ":self" | (string | ":self")[],
  doc: Document,
): Element[] {
  const list = ([] as (string | ":self")[]).concat(selectors);
  for (const sel of list) {
    if (!sel || sel === ":self") continue;
    const found = queryElementsSafe(sel, doc);
    if (found.length > 0) return found;
  }
  return [];
}

/**
 * 复用站点 metadata 的 rows 选择器及常见架构默认规则，定位真实 DOM 中的种子行。
 */
export function resolveLiveListRows(
  doc: Document,
  site: TSite,
  selectors: TSchemaMetadataListSelectors,
): Element[] {
  const rowsConfig = selectors.rows;
  let rows: Element[] = [];

  if (rowsConfig?.selector) {
    rows = findRowsBySelectors(rowsConfig.selector, doc);
    if (rowsConfig.filter) {
      try {
        const filtered = rowsConfig.filter(rows as any);
        if (Array.isArray(filtered)) {
          rows = filtered as Element[];
        }
      } catch {
        // ignore filter failure on live DOM
      }
    } else if ((rowsConfig.merge ?? 1) > 1 && rows.length > 0) {
      const step = rowsConfig.merge!;
      const mergedPrimaryRows: Element[] = [];
      for (let i = 0; i < rows.length; i += step) {
        mergedPrimaryRows.push(rows[i]);
      }
      rows = mergedPrimaryRows;
    }
  } else {
    const schema = site.metadata.schema;
    if (schema === "NexusPHP") {
      const legacyTable = "table.torrents:last";
      const hasThead = queryElementsSafe(`${legacyTable} > thead > tr`, doc).length > 0;
      rows = queryElementsSafe(`${legacyTable} > tbody > tr${hasThead ? "" : ":gt(0)"}`, doc);
    } else if (schema === "Gazelle") {
      rows = queryElementsSafe("table.torrent_table:last tr:gt(0)", doc);
    } else if (schema === "Luminance") {
      rows = queryElementsSafe("table#torrent_table:last tr:gt(0)", doc);
    }
  }

  return rows.filter((el) => el instanceof Element);
}

function toSafeAnchorElement(el: Element | null | undefined): HTMLElement | null {
  if (!el || !(el instanceof HTMLElement)) return null;
  if (el.closest(`[${INLINE_CONTROL_ATTR}]`)) return null;
  const enclosingAnchor = el.closest("a[href]") as HTMLElement | null;
  if (enclosingAnchor) return enclosingAnchor;
  return el;
}

function extractTitleSelectors(selectors: TSchemaMetadataListSelectors): string[] {
  const titleSel = selectors.title?.selector;
  if (!titleSel) return [];
  return ([] as string[]).concat(titleSel).filter((s) => typeof s === "string" && s.trim() !== "" && s !== ":self");
}

function isLikelyDetailLinkForId(href: string, idStr: string): boolean {
  if (!href || !idStr) return false;
  const escaped = idStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`[?&](?:id|tid|torrentid|torrent_id)=${escaped}(?:&|$)`, "i"),
    new RegExp(`/(?:torrents?|details?)/${escaped}(?:/|\\?|$)`, "i"),
  ];
  if (!patterns.some((p) => p.test(href))) return false;
  // 排除明显不是详情标题的链接（如评论、做种者列表、举报等）
  if (/(?:comments|peers|snatches|report|bookmark|thanks|userdetails|action=download)/i.test(href)) {
    return false;
  }
  return true;
}

function findBestAnchorInRow(
  row: Element,
  torrent: ITorrent,
  titleSelectors: string[],
  pageUrl: string,
): { anchorEl: HTMLElement; placement: "before" | "prepend" } | null {
  // 1. 优先使用站点声明的 title 选择器
  for (const sel of titleSelectors) {
    const matched = queryElementsSafe(sel, row)[0];
    if (matched) {
      const safe = toSafeAnchorElement(matched);
      if (safe && safe.parentElement) {
        return { anchorEl: safe, placement: "before" };
      }
    }
  }

  const anchors = Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(
    (a) => !a.closest(`[${INLINE_CONTROL_ATTR}]`),
  );

  const targetUrl = normalizeComparableUrl(torrent.url, pageUrl);
  const targetLink = normalizeComparableUrl(torrent.link, pageUrl);
  const idStr = torrent.id !== undefined && torrent.id !== null ? String(torrent.id).trim() : "";

  // 2. 精准匹配详情页 URL
  if (targetUrl) {
    const urlMatches = anchors.filter((a) => normalizeComparableUrl(a.getAttribute("href") || "", pageUrl) === targetUrl);
    const preferred = urlMatches.find((a) => (a.textContent || "").trim().length > 0 || a.getAttribute("title")) ?? urlMatches[0];
    if (preferred && preferred.parentElement) {
      return { anchorEl: preferred, placement: "before" };
    }
  }

  // 3. 精准匹配种子 ID 对应的详情链接
  if (idStr) {
    const idMatches = anchors.filter((a) => isLikelyDetailLinkForId(a.getAttribute("href") || "", idStr));
    const preferred = idMatches.find((a) => (a.textContent || "").trim().length > 0 || a.getAttribute("title")) ?? idMatches[0];
    if (preferred && preferred.parentElement) {
      return { anchorEl: preferred, placement: "before" };
    }
  }

  // 4. 匹配下载链接（例如 Gazelle 子行只展示下载与规格链接）
  if (targetLink) {
    const linkMatch = anchors.find((a) => normalizeComparableUrl(a.getAttribute("href") || "", pageUrl) === targetLink);
    if (linkMatch && linkMatch.parentElement) {
      return { anchorEl: linkMatch, placement: "before" };
    }
  }

  // 5. 兜底：行内第一个带文字的常规链接
  const textAnchor = anchors.find(
    (a) =>
      (a.textContent || "").trim().length >= 3 &&
      !/(?:userdetails|browse\.php\?cat=|torrents\.php\?cat=)/i.test(a.getAttribute("href") || ""),
  );
  if (textAnchor && textAnchor.parentElement) {
    return { anchorEl: textAnchor, placement: "before" };
  }

  // 6. 最终兜底：行内第一个 td
  const firstTd = row.querySelector<HTMLElement>(":scope > td");
  if (firstTd) {
    return { anchorEl: firstTd, placement: "prepend" };
  }

  return null;
}

function buildRowLinkIndex(
  rows: Element[],
  pageUrl: string,
): {
  byUrl: Map<string, { row: Element; anchor: HTMLAnchorElement }[]>;
  byLink: Map<string, { row: Element; anchor: HTMLAnchorElement }[]>;
  allRowAnchors: { row: Element; anchors: HTMLAnchorElement[] }[];
} {
  const byUrl = new Map<string, { row: Element; anchor: HTMLAnchorElement }[]>();
  const byLink = new Map<string, { row: Element; anchor: HTMLAnchorElement }[]>();
  const allRowAnchors: { row: Element; anchors: HTMLAnchorElement[] }[] = [];

  for (const row of rows) {
    const anchors = Array.from(row.querySelectorAll<HTMLAnchorElement>("a[href]")).filter(
      (a) => !a.closest(`[${INLINE_CONTROL_ATTR}]`),
    );
    allRowAnchors.push({ row, anchors });
    for (const anchor of anchors) {
      const norm = normalizeComparableUrl(anchor.getAttribute("href") || "", pageUrl);
      if (!norm) continue;
      const list = byUrl.get(norm);
      if (list) list.push({ row, anchor });
      else byUrl.set(norm, [{ row, anchor }]);

      const linkList = byLink.get(norm);
      if (linkList) linkList.push({ row, anchor });
      else byLink.set(norm, [{ row, anchor }]);
    }
  }

  return { byUrl, byLink, allRowAnchors };
}

/**
 * 将站点解析器得到的 ITorrent 列表与当前页面的真实 DOM 行/标题节点一一映射。
 */
export function matchTorrentsToLiveAnchors(
  doc: Document,
  site: TSite,
  torrents: ITorrent[],
  pageUrl: string,
): MatchedListRow[] {
  if (torrents.length === 0) return [];

  const selectors = resolveEffectiveListSelectors(site, pageUrl);
  const titleSelectors = extractTitleSelectors(selectors);
  const liveRows = resolveLiveListRows(doc, site, selectors);

  const results: MatchedListRow[] = [];
  const claimedAnchors = new Set<HTMLElement>();
  const usedKeys = new Set<string>();

  const makeUniqueKey = (t: ITorrent, idx: number): string => {
    const base = getTorrentKey(t, idx);
    if (!usedKeys.has(base)) {
      usedKeys.add(base);
      return base;
    }
    const dedup = `${base}#${idx}`;
    usedKeys.add(dedup);
    return dedup;
  };

  // 快速精确路径：真实 DOM 行数与解析出的种子数完全一致（覆盖 NexusPHP / Unit3D / M-Team / Luminance 等 95%+ 站点）
  if (liveRows.length === torrents.length) {
    for (let i = 0; i < torrents.length; i++) {
      const torrent = torrents[i];
      if (!torrent.id && !torrent.url && !torrent.link) continue;
      const row = liveRows[i];
      const found = findBestAnchorInRow(row, torrent, titleSelectors, pageUrl);
      if (!found || claimedAnchors.has(found.anchorEl)) continue;
      if (!found.anchorEl.parentElement) continue;
      claimedAnchors.add(found.anchorEl);
      results.push({
        key: makeUniqueKey(torrent, i),
        torrent,
        rowEl: row,
        anchorEl: found.anchorEl,
        placement: found.placement,
      });
    }
    if (results.length > 0) {
      return results;
    }
  }

  // 通用回退路径：行数不一致（如 Gazelle 分组表、部分行跳过、自定义 transformListPage）时，按 URL / ID / 下载链接精准对齐
  const candidateRows = liveRows.length > 0 ? liveRows : Array.from(doc.querySelectorAll("tr"));
  const index = buildRowLinkIndex(candidateRows, pageUrl);

  for (let i = 0; i < torrents.length; i++) {
    const torrent = torrents[i];
    if (!torrent.id && !torrent.url && !torrent.link) continue;
    const targetUrl = normalizeComparableUrl(torrent.url, pageUrl);
    const targetLink = normalizeComparableUrl(torrent.link, pageUrl);
    const idStr = torrent.id !== undefined && torrent.id !== null ? String(torrent.id).trim() : "";

    let chosen: { row: Element; anchorEl: HTMLElement; placement: "before" | "prepend" } | null = null;

    // 1. 通过 torrent.url 匹配
    if (targetUrl) {
      const hits = index.byUrl.get(targetUrl) ?? [];
      const hit =
        hits.find((h) => !claimedAnchors.has(h.anchor) && ((h.anchor.textContent || "").trim().length > 0 || h.anchor.getAttribute("title"))) ??
        hits.find((h) => !claimedAnchors.has(h.anchor));
      if (hit) {
        chosen = { row: hit.row, anchorEl: hit.anchor, placement: "before" };
      }
    }

    // 2. 通过 torrent.link 匹配（Gazelle 常见）
    if (!chosen && targetLink) {
      const hits = index.byLink.get(targetLink) ?? [];
      const hit = hits.find((h) => !claimedAnchors.has(h.anchor));
      if (hit) {
        const betterInRow = findBestAnchorInRow(hit.row, torrent, titleSelectors, pageUrl);
        if (betterInRow && !claimedAnchors.has(betterInRow.anchorEl)) {
          chosen = { row: hit.row, anchorEl: betterInRow.anchorEl, placement: betterInRow.placement };
        } else {
          chosen = { row: hit.row, anchorEl: hit.anchor, placement: "before" };
        }
      }
    }

    // 3. 通过 torrent.id 匹配详情链接
    if (!chosen && idStr) {
      outer: for (const entry of index.allRowAnchors) {
        for (const a of entry.anchors) {
          if (claimedAnchors.has(a)) continue;
          if (isLikelyDetailLinkForId(a.getAttribute("href") || "", idStr)) {
            chosen = { row: entry.row, anchorEl: a, placement: "before" };
            break outer;
          }
        }
      }
    }

    if (chosen && chosen.anchorEl.parentElement && !claimedAnchors.has(chosen.anchorEl)) {
      claimedAnchors.add(chosen.anchorEl);
      results.push({
        key: makeUniqueKey(torrent, i),
        torrent,
        rowEl: chosen.row,
        anchorEl: chosen.anchorEl,
        placement: chosen.placement,
      });
    }
  }

  return results;
}

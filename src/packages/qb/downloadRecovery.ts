export function extractHtmlTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 80) : "";
}

/**
 * 判断下载链接是否已包含签名/令牌参数（如 downhash / passkey / sign / authkey）。
 */
export function hasSignedDownloadParam(urlStr: string): boolean {
  return /[?&](?:downhash|passkey|sign|authkey|torrent_pass|hash)=/i.test(urlStr);
}

/**
 * 检测 NexusPHP 下载确认/提示页（如 downloadnotice.php?torrentid=xxx&type=firsttime/client/ratio，
 * 或含 letdown=1 的大体积/非免费确认页），生成带 letdown=1 的直接下载链接。
 */
export function extractLetdownUrl(html: string, finalUrl: string, originalUrl?: string): string | null {
  const baseUrl = finalUrl || originalUrl || "";
  if (!baseUrl) return null;

  // 1. HTML 中显式给出了带 letdown=1 的确认链接
  if (html && /letdown\s*=\s*1/i.test(html)) {
    const hrefMatch = html.match(/(?:href|action)\s*=\s*["']([^"']*letdown=1[^"']*)["']/i);
    if (hrefMatch?.[1]) {
      try {
        const unescaped = hrefMatch[1].replace(/&amp;/gi, "&");
        return new URL(unescaped, baseUrl).toString();
      } catch {
        // fall through
      }
    }

    try {
      const target = new URL(originalUrl || baseUrl);
      if (!target.searchParams.has("letdown")) {
        target.searchParams.set("letdown", "1");
        return target.toString();
      }
    } catch {
      // ignore
    }
  }

  // 2. 重定向到了 NexusPHP 的 downloadnotice.php（如 type=firsttime / client / ratio）
  if (/downloadnotice\.php/i.test(finalUrl)) {
    // 优先在原 download.php 链接上追加 letdown=1
    if (originalUrl) {
      try {
        const orig = new URL(originalUrl);
        if (/download\.php/i.test(orig.pathname) && !orig.searchParams.has("letdown")) {
          orig.searchParams.set("letdown", "1");
          return orig.toString();
        }
      } catch {
        // fall through
      }
    }

    // 否则从 downloadnotice.php?torrentid=xxx 还原 /download.php?id=xxx&letdown=1
    try {
      const noticeUrl = new URL(finalUrl);
      const torrentId = noticeUrl.searchParams.get("torrentid") || noticeUrl.searchParams.get("id");
      if (torrentId) {
        return new URL(`/download.php?id=${encodeURIComponent(torrentId)}&letdown=1`, noticeUrl.origin).toString();
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * 从真实拉取到的详情页 HTML 中提取下载链接（绕过 NexusPHP.getTorrentDownloadLink 的裸链接捷径）。
 * 优先返回带 downhash / passkey / sign / letdown 的签名下载链接，并使用 detailUrl 作为基准 URL 解析相对路径。
 */
export function extractDownloadLinkFromDetailHtml(
  html: string,
  detailUrl: string,
  selectors: string[] = [],
  attr = "href",
): string | null {
  if (!html) return null;

  const candidates: string[] = [];
  const pushCandidate = (raw: string | null | undefined) => {
    if (!raw) return;
    const cleaned = raw.trim().replace(/&amp;/gi, "&");
    if (!cleaned || /^javascript:/i.test(cleaned) || cleaned === "#") return;
    try {
      const abs = new URL(cleaned, detailUrl).toString();
      if (!candidates.includes(abs)) {
        candidates.push(abs);
      }
    } catch {
      // ignore invalid URL
    }
  };

  // 1. 如果运行环境有 DOMParser（如 Chrome Offscreen / Content Script），先按站点 detail 选择器匹配
  if (typeof DOMParser !== "undefined" && selectors.length > 0) {
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      for (const sel of selectors) {
        try {
          const matched = doc.querySelectorAll(sel);
          for (const el of Array.from(matched)) {
            const val = el.getAttribute(attr) || el.getAttribute("href") || el.getAttribute("value");
            pushCandidate(val);
          }
        } catch {
          // ignore non-standard selector (handled by regex fallback below)
        }
      }
    } catch {
      // ignore DOMParser error
    }
  }

  // 2. 正则扫描 HTML 中所有带签名参数的 download.php 链接（覆盖 <input value="..."> / onclick 等场景）
  const signedDownloadRegex =
    /(?:https?:\/\/[^"'<>\s]+)?\/?download\.php\?[^"'<>\s]*(?:downhash|passkey|sign|authkey|torrent_pass|letdown)=[^"'<>\s]+/gi;
  for (const match of html.matchAll(signedDownloadRegex)) {
    pushCandidate(match[0]);
  }

  // 3. 如果还没找到，再兜底扫描 <a href="...download.php?id=...">
  if (candidates.length === 0) {
    const bareHrefRegex = /href\s*=\s*["']([^"']*download\.php\?[^"']+)["']/gi;
    for (const match of html.matchAll(bareHrefRegex)) {
      pushCandidate(match[1]);
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  let expectedId: string | null = null;
  try {
    const du = new URL(detailUrl);
    expectedId = du.searchParams.get("id") || du.searchParams.get("tid");
  } catch {
    // ignore
  }

  const matchesExpectedId = (u: string): boolean => {
    if (!expectedId) return true;
    try {
      const parsed = new URL(u);
      const cid = parsed.searchParams.get("id") || parsed.searchParams.get("tid");
      return !cid || cid === expectedId;
    } catch {
      return true;
    }
  };

  const preferred = candidates.filter(matchesExpectedId);
  const pool = preferred.length > 0 ? preferred : candidates;

  // 优先返回带签名参数（downhash/passkey/sign 等）的链接，其次带 letdown=1 的链接，最后第一个候选
  const signed = pool.find((u) => hasSignedDownloadParam(u));
  if (signed) return signed;

  const withLetdown = pool.find((u) => /[?&]letdown=1(?:&|$)/i.test(u));
  if (withLetdown) return withLetdown;

  return pool[0];
}

/**
 * 从裸下载链接（如 download.php?id=12345）推断对应种子的详情页地址，
 * 以便在裸链接失败时回退到详情页提取带 downhash / passkey 的签名下载链接。
 */
export function inferDetailPageUrl(
  linkUrl: string,
  detailPatterns: (string | RegExp)[],
  siteOrigin: string,
  pageUrl?: string,
): string | null {
  const matchesDetailPattern = (candidate: string) =>
    detailPatterns.some((pattern) =>
      pattern instanceof RegExp ? pattern.test(candidate) : new RegExp(pattern, "i").test(candidate),
    );

  // 如果当前所在页面本身就是详情页，直接使用
  if (pageUrl && matchesDetailPattern(pageUrl)) {
    return pageUrl;
  }

  let parsed: URL;
  try {
    parsed = new URL(linkUrl, siteOrigin);
  } catch {
    return null;
  }

  const torrentId =
    parsed.searchParams.get("id") ||
    parsed.searchParams.get("tid") ||
    parsed.searchParams.get("torrent_id") ||
    parsed.pathname.match(/\/download\/(\d+)(?:\/|$)/i)?.[1] ||
    parsed.pathname.match(/\/(\d+)\/download(?:\/|$)/i)?.[1];

  if (!torrentId) {
    return null;
  }

  const originBase = parsed.origin ? `${parsed.origin}/` : siteOrigin;
  const patternTexts = detailPatterns.map((p) => (p instanceof RegExp ? p.source : p));

  if (patternTexts.some((p) => /plugin_details\.php/i.test(p))) {
    return new URL(`/plugin_details.php?id=${torrentId}`, originBase).toString();
  }
  if (patternTexts.some((p) => /details\.php/i.test(p))) {
    return new URL(`/details.php?id=${torrentId}`, originBase).toString();
  }
  if (patternTexts.some((p) => /\/torrents\//i.test(p))) {
    return new URL(`/torrents/${torrentId}`, originBase).toString();
  }
  if (patternTexts.some((p) => /\/detail\//i.test(p))) {
    return new URL(`/detail/${torrentId}`, originBase).toString();
  }

  // NexusPHP 风格下载链接默认对应 /details.php?id=<id>
  if (/download\.php/i.test(parsed.pathname)) {
    return new URL(`/details.php?id=${torrentId}`, originBase).toString();
  }

  return null;
}

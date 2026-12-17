export function extractHtmlTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 80) : "";
}

/**
 * 检测 NexusPHP 下载确认页（如大体积/非免费种子提示页，需附带 letdown=1）。
 */
export function extractLetdownUrl(html: string, currentUrl: string): string | null {
  if (!html || !/letdown\s*=\s*1/i.test(html)) {
    return null;
  }

  // 优先从确认按钮 <a href="...letdown=1..."> 或 <form action="...letdown=1..."> 提取
  const hrefMatch = html.match(/(?:href|action)\s*=\s*["']([^"']*letdown=1[^"']*)["']/i);
  if (hrefMatch?.[1]) {
    try {
      const unescaped = hrefMatch[1].replace(/&amp;/gi, "&");
      return new URL(unescaped, currentUrl).toString();
    } catch {
      // fall through
    }
  }

  // 兜底直接在原下载链接上追加 letdown=1
  try {
    const u = new URL(currentUrl);
    if (!u.searchParams.has("letdown")) {
      u.searchParams.set("letdown", "1");
      return u.toString();
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * 判断下载链接是否已包含签名/令牌参数（如 downhash / passkey / sign / authkey）。
 */
export function hasSignedDownloadParam(urlStr: string): boolean {
  return /[?&](?:downhash|passkey|sign|authkey|torrent_pass|hash)=/i.test(urlStr);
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

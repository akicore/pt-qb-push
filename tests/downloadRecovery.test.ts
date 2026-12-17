import { describe, expect, it } from "vitest";
import {
  extractDownloadLinkFromDetailHtml,
  extractHtmlTitle,
  extractLetdownUrl,
  hasSignedDownloadParam,
  inferDetailPageUrl,
} from "../src/packages/qb/downloadRecovery.ts";
import {
  LOGS_STORAGE_KEY,
  maskSensitiveUrl,
  sanitizeDetail,
  subscribeLogs,
  writeLogEntrySerialized,
  type LogEntry,
} from "../src/shared/logger.ts";

describe("downloadRecovery helpers", () => {
  it("extracts HTML title for diagnostics", () => {
    expect(extractHtmlTitle("<html><head><title> 憨憨 :: 提示 </title></head></html>")).toBe("憨憨 :: 提示");
    expect(extractHtmlTitle("no title here")).toBe("");
  });

  it("extracts NexusPHP letdown=1 confirmation URL from HTML and downloadnotice.php redirects", () => {
    const html = '<a href="download.php?id=12345&amp;letdown=1">继续下载</a>';
    expect(extractLetdownUrl(html, "https://hhanclub.net/download.php?id=12345")).toBe(
      "https://hhanclub.net/download.php?id=12345&letdown=1",
    );
    expect(extractLetdownUrl("<html>普通页面</html>", "https://hhanclub.net/download.php?id=12345")).toBeNull();

    // hhanclub.net downloadnotice.php?torrentid=229854&type=firsttime (no explicit letdown=1 anchor in HTML)
    expect(
      extractLetdownUrl(
        "<html><title>HHCLUB :: 下载提示 - Powered by NexusPHP</title><form method='post'></form></html>",
        "https://hhanclub.net/downloadnotice.php?torrentid=229854&type=firsttime",
        "https://hhanclub.net/download.php?id=229854",
      ),
    ).toBe("https://hhanclub.net/download.php?id=229854&letdown=1");

    expect(
      extractLetdownUrl(
        "<html><title>下载提示</title></html>",
        "https://hhanclub.net/downloadnotice.php?torrentid=229854&type=firsttime",
      ),
    ).toBe("https://hhanclub.net/download.php?id=229854&letdown=1");
  });

  it("extracts signed download link from real detail page HTML and prefers matching torrent id", () => {
    const html = `
      <html><body>
        <a href="download.php?id=111111&amp;passkey=other_torrent_key">other</a>
        <a href="download.php?id=229854">bare</a>
        <input value="https://hhanclub.net/download.php?id=229854&amp;downhash=abc123.xyz789" />
      </body></html>
    `;
    expect(
      extractDownloadLinkFromDetailHtml(html, "https://hhanclub.net/details.php?id=229854", [
        'a[href*="download.php?id="][href*="&downhash="]',
        'a[href*="download.php?id="]',
      ]),
    ).toBe("https://hhanclub.net/download.php?id=229854&downhash=abc123.xyz789");
  });

  it("detects signed download params accurately", () => {
    expect(hasSignedDownloadParam("https://hhanclub.net/download.php?id=123")).toBe(false);
    expect(hasSignedDownloadParam("https://hhanclub.net/download.php?id=123&downhash=abc.def")).toBe(true);
    expect(hasSignedDownloadParam("https://hhanclub.net/download.php?id=123&passkey=xyz")).toBe(true);
    expect(hasSignedDownloadParam("https://hdsky.me/download.php?id=123&t=1&sign=abc")).toBe(true);
  });

  it("infers detail page URL from bare NexusPHP / OpenCD / Unit3D download link", () => {
    expect(
      inferDetailPageUrl(
        "https://hhanclub.net/download.php?id=98765",
        ["/details.php"],
        "https://hhanclub.net/",
        "https://hhanclub.net/torrents.php",
      ),
    ).toBe("https://hhanclub.net/details.php?id=98765");

    expect(
      inferDetailPageUrl(
        "https://open.cd/download.php?id=54321",
        ["/plugin_details.php"],
        "https://open.cd/",
      ),
    ).toBe("https://open.cd/plugin_details.php?id=54321");

    expect(
      inferDetailPageUrl(
        "https://hhanclub.net/download.php?id=98765",
        ["/details.php"],
        "https://hhanclub.net/",
        "https://hhanclub.net/details.php?id=98765&hit=1",
      ),
    ).toBe("https://hhanclub.net/details.php?id=98765&hit=1");
  });

  it("masks sensitive URL query params and token fields for safe log sharing", () => {
    const masked = maskSensitiveUrl("https://hhanclub.net/download.php?id=123&passkey=abcdef1234567890&downhash=1234567890xyz");
    expect(masked).toContain("id=123");
    expect(masked).not.toContain("abcdef1234567890");
    expect(masked).not.toContain("1234567890xyz");
    expect(masked).toContain("passkey=abcd***890(len=16)");

    const detail = sanitizeDetail({ token: "qbt_secret_value", linkUrl: "https://a.test/d?passkey=1234567890" }) as any;
    expect(detail.token).toBe("***(len=16)");
    expect(detail.linkUrl).not.toContain("1234567890");
  });

  it("serializes concurrent log writes and notifies subscribers live", async () => {
    const store: Record<string, any> = {};
    const listeners: Array<(changes: Record<string, any>, area: string) => void> = [];
    const origChrome = (globalThis as any).chrome;
    (globalThis as any).chrome = {
      storage: {
        local: {
          get: async (key: string) => {
            await new Promise((r) => setTimeout(r, 5));
            return { [key]: store[key] };
          },
          set: async (obj: Record<string, any>) => {
            const changes: Record<string, any> = {};
            for (const [k, v] of Object.entries(obj)) {
              changes[k] = { oldValue: store[k], newValue: v };
              store[k] = v;
            }
            for (const fn of listeners) fn(changes, "local");
          },
        },
        onChanged: {
          addListener: (fn: any) => listeners.push(fn),
          removeListener: (fn: any) => {
            const idx = listeners.indexOf(fn);
            if (idx >= 0) listeners.splice(idx, 1);
          },
        },
      },
    };

    try {
      const seenCounts: number[] = [];
      const unsub = subscribeLogs((logs) => seenCounts.push(logs.length));
      const make = (n: number): LogEntry => ({
        id: `id-${n}`,
        time: 1000 + n,
        level: "info",
        source: "system",
        message: `msg-${n}`,
      });

      await Promise.all([
        writeLogEntrySerialized(make(1)),
        writeLogEntrySerialized(make(2)),
        writeLogEntrySerialized(make(3)),
      ]);
      unsub();

      const saved = store[LOGS_STORAGE_KEY] as LogEntry[];
      expect(saved).toHaveLength(3);
      expect(saved.map((x) => x.id)).toEqual(["id-3", "id-2", "id-1"]);
      expect(seenCounts).toEqual([1, 2, 3]);
    } finally {
      (globalThis as any).chrome = origChrome;
    }
  });
});

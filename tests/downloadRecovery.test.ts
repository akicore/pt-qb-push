import { describe, expect, it } from "vitest";
import {
  extractHtmlTitle,
  extractLetdownUrl,
  hasSignedDownloadParam,
  inferDetailPageUrl,
} from "../src/packages/qb/downloadRecovery.ts";
import { maskSensitiveUrl, sanitizeDetail } from "../src/shared/logger.ts";

describe("downloadRecovery helpers", () => {
  it("extracts HTML title for diagnostics", () => {
    expect(extractHtmlTitle("<html><head><title> 憨憨 :: 提示 </title></head></html>")).toBe("憨憨 :: 提示");
    expect(extractHtmlTitle("no title here")).toBe("");
  });

  it("extracts NexusPHP letdown=1 confirmation URL from HTML", () => {
    const html = '<a href="download.php?id=12345&amp;letdown=1">继续下载</a>';
    expect(extractLetdownUrl(html, "https://hhanclub.net/download.php?id=12345")).toBe(
      "https://hhanclub.net/download.php?id=12345&letdown=1",
    );
    expect(extractLetdownUrl("<html>普通页面</html>", "https://hhanclub.net/download.php?id=12345")).toBeNull();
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
});

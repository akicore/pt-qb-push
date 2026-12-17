import { describe, expect, it, vi } from "vitest";
import type { TSite } from "@ptd/site";

vi.mock("sizzle", () => ({ default: () => [] }));

import {
  getTorrentKey,
  normalizeComparableUrl,
  resolveEffectiveListSelectors,
} from "../src/entries/content-script/app/listRowMatcher.ts";
import { mergeWithDefaultSettings } from "../src/shared/storage.ts";

describe("listRowMatcher helpers", () => {
  it("normalizes relative and volatile PT torrent URLs for reliable matching", () => {
    const base = "https://hdsky.me/torrents.php";
    expect(normalizeComparableUrl("details.php?id=12345&hit=1", base)).toBe(
      "https://hdsky.me/details.php?id=12345",
    );
    expect(normalizeComparableUrl("https://hdsky.me/details.php?id=12345#top", base)).toBe(
      "https://hdsky.me/details.php?id=12345",
    );
    expect(normalizeComparableUrl("/detail/998877/", "https://kp.m-team.cc/browse")).toBe(
      "https://kp.m-team.cc/detail/998877",
    );
    expect(normalizeComparableUrl("magnet:?xt=urn:btih:abc", base)).toBe("magnet:?xt=urn:btih:abc");
    expect(normalizeComparableUrl("javascript:void(0)", base)).toBe("");
  });

  it("derives stable torrent keys preferring id, then url, then link", () => {
    expect(getTorrentKey({ id: 42, url: "https://a.test/1" })).toBe("id:42");
    expect(getTorrentKey({ url: "https://a.test/1", link: "https://a.test/dl/1" })).toBe("url:https://a.test/1");
    expect(getTorrentKey({ link: "https://a.test/dl/1" })).toBe("link:https://a.test/dl/1");
    expect(getTorrentKey({}, 3)).toBe("idx:3");
  });

  it("merges list selectors with search selectors according to mergeSearchSelectors", () => {
    const mockSite = {
      metadata: {
        search: {
          selectors: {
            rows: { selector: "table.default > tr" },
            title: { selector: "a.default-title" },
          },
        },
        list: [
          {
            urlPattern: ["/browse"],
            mergeSearchSelectors: false,
            selectors: {
              rows: { selector: "div.app table > tbody > tr" },
              title: { selector: "a[href*='/detail/'] strong" },
            },
          },
          {
            urlPattern: ["/torrents.php"],
            mergeSearchSelectors: true,
            selectors: {
              rows: { selector: "table.torrents > tbody > tr:gt(0)" },
            },
          },
        ],
      },
    } as unknown as TSite;

    const browseSelectors = resolveEffectiveListSelectors(mockSite, "https://kp.m-team.cc/browse");
    expect(browseSelectors.rows?.selector).toBe("div.app table > tbody > tr");
    expect(browseSelectors.title?.selector).toBe("a[href*='/detail/'] strong");

    const phpSelectors = resolveEffectiveListSelectors(mockSite, "https://pt.test/torrents.php");
    expect(phpSelectors.rows?.selector).toBe("table.torrents > tbody > tr:gt(0)");
    expect(phpSelectors.title?.selector).toBe("a.default-title");
  });

  it("defaults enableListEnhancement to true for legacy saved settings", () => {
    const merged = mergeWithDefaultSettings({
      ui: {
        defaultOpenMenu: true,
        showContextMenu: true,
        enableDragDrop: true,
      } as any,
    });
    expect(merged.ui.enableListEnhancement).toBe(true);
  });
});

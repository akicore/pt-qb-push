import { afterEach, describe, expect, it, vi } from "vitest";
import { buildAddTorrentFormData, normalizeQBAddress, normalizeQBToken } from "../src/packages/qb/client.ts";
import { parseBatchDirectories, resolveEffectiveTag } from "../src/shared/qbHelper.ts";
import { loadSettings, saveSettings } from "../src/shared/storage.ts";
import { DEFAULT_EXTENSION_SETTINGS } from "../src/shared/types.ts";

describe("QBTokenClient helpers", () => {
  it("normalizes Bearer prefix and whitespace in API token", () => {
    expect(normalizeQBToken("  qbt_abc123  ")).toBe("qbt_abc123");
    expect(normalizeQBToken("Bearer qbt_abc123")).toBe("qbt_abc123");
    expect(normalizeQBToken("bearer   qbt_xyz999  ")).toBe("qbt_xyz999");
  });

  it("normalizes QB address trailing slashes", () => {
    expect(normalizeQBAddress("http://192.168.1.10:8080///")).toBe("http://192.168.1.10:8080");
  });

  it("builds FormData with savepath, tag, optional category, and autoTMM=false when both path and category given", () => {
    const fd = buildAddTorrentFormData(
      { type: "url", url: "magnet:?xt=urn:btih:123456" },
      {
        savePath: "/downloads/movies",
        tag: "cineflow, 4k",
        category: "movies",
        addAtPaused: true,
        skipChecking: true,
        sequentialDownload: true,
        firstLastPiecePrio: true,
      },
    );

    expect(fd.get("urls")).toBe("magnet:?xt=urn:btih:123456");
    expect(fd.get("savepath")).toBe("/downloads/movies");
    expect(fd.get("tags")).toBe("cineflow, 4k");
    expect(fd.get("category")).toBe("movies");
    expect(fd.get("autoTMM")).toBe("false");
    expect(fd.get("paused")).toBe("true");
    expect(fd.get("stopped")).toBe("true");
    expect(fd.get("skip_checking")).toBe("true");
    expect(fd.get("seedMode")).toBe("true");
    expect(fd.get("sequentialDownload")).toBe("true");
    expect(fd.get("firstLastPiecePrio")).toBe("true");
  });

  it("enables autoTMM when using category: prefix in savePath", () => {
    const fd = buildAddTorrentFormData(
      { type: "url", url: "magnet:?xt=urn:btih:abcdef" },
      { savePath: "category:tv-shows", tag: "tv" },
    );

    expect(fd.get("savepath")).toBeNull();
    expect(fd.get("category")).toBe("tv-shows");
    expect(fd.get("autoTMM")).toBe("true");
    expect(fd.get("tags")).toBe("tv");
  });

  it("enables autoTMM when only category is provided without savePath", () => {
    const fd = buildAddTorrentFormData(
      { type: "url", url: "magnet:?xt=urn:btih:abcdef" },
      { category: "anime", tag: "bangumi" },
    );

    expect(fd.get("savepath")).toBeNull();
    expect(fd.get("category")).toBe("anime");
    expect(fd.get("autoTMM")).toBe("true");
    expect(fd.get("tags")).toBe("bangumi");
  });
});

describe("QB defaultTag & batch directory import helpers", () => {
  it("resolves effective tag with priority: override > directory tag > downloader defaultTag", () => {
    const dl = { defaultTag: "cineflow" };
    expect(resolveEffectiveTag(dl, undefined)).toBe("cineflow");
    expect(resolveEffectiveTag(dl, { tag: "" })).toBe("cineflow");
    expect(resolveEffectiveTag(dl, { tag: "  " })).toBe("cineflow");
    expect(resolveEffectiveTag(dl, { tag: "保种" })).toBe("保种");
    expect(resolveEffectiveTag(dl, { tag: "保种" }, "临时标签")).toBe("临时标签");
    expect(resolveEffectiveTag({ defaultTag: "" }, { tag: "" })).toBe("");
  });

  it("parses one-path-per-line and optional pipe-delimited fields while skipping duplicates", () => {
    const existing = [{ id: "e1", name: "Movies", path: "/downloads/movies", tag: "", category: "" }];
    const raw = [
      "  /downloads/movies  ",
      "",
      "/downloads/tv",
      "/downloads/tv",
      "/downloads/anime | 动漫 | bangumi",
      "/downloads/music | 无损 | music | audio",
      "D:\\Media\\4K | 4K原盘",
    ].join("\n");

    const res = parseBatchDirectories(raw, existing);
    expect(res.totalValidLines).toBe(6);
    expect(res.skippedDuplicates).toBe(2);
    expect(res.items).toHaveLength(4);
    expect(res.items[0]).toMatchObject({ path: "/downloads/tv", name: "", tag: "", category: "" });
    expect(res.items[1]).toMatchObject({ path: "/downloads/anime", name: "动漫", tag: "bangumi", category: "" });
    expect(res.items[2]).toMatchObject({ path: "/downloads/music", name: "无损", tag: "music", category: "audio" });
    expect(res.items[3]).toMatchObject({ path: "D:\\Media\\4K", name: "4K原盘", tag: "", category: "" });
  });
});

describe("storage offscreen proxy fallback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("proxies loadSettings and saveSettings via chrome.runtime.sendMessage when chrome.storage is unavailable (offscreen document)", async () => {
    const mockSend = vi.fn().mockImplementation(async (msg) => {
      if (msg.type === "getSettings") {
        return {
          ok: true,
          data: {
            ...DEFAULT_EXTENSION_SETTINGS,
            downloaders: [{ id: "qb1", name: "qb-gd", address: "http://qb.example", token: "qbt_1", enabled: true, bypassCSRF: true, autoStart: true, directories: [], sortIndex: 0 }],
          },
        };
      }
      if (msg.type === "setSettings") {
        return { ok: true };
      }
      return { ok: false, error: "unexpected" };
    });

    vi.stubGlobal("chrome", {
      runtime: { sendMessage: mockSend },
      // storage intentionally omitted to simulate Chrome MV3 Offscreen Document
    });

    const loaded = await loadSettings();
    expect(loaded.downloaders).toHaveLength(1);
    expect(loaded.downloaders[0].name).toBe("qb-gd");
    expect(mockSend).toHaveBeenCalledWith({
      __ptqb__: true,
      target: "background",
      type: "getSettings",
      data: undefined,
    });

    await saveSettings(loaded);
    expect(mockSend).toHaveBeenCalledWith({
      __ptqb__: true,
      target: "background",
      type: "setSettings",
      data: { settings: loaded },
    });
  });
});

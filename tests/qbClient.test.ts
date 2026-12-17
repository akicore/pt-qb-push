import { describe, expect, it } from "vitest";
import { buildAddTorrentFormData, normalizeQBAddress, normalizeQBToken } from "../src/packages/qb/client.ts";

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

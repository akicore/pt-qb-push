import { describe, expect, it } from "vitest";
import { matchLinkToSite, matchUrlToSite } from "../src/entries/background/siteMatcher.ts";
import { DEFAULT_EXTENSION_SETTINGS, type ExtensionSettings } from "../src/shared/types.ts";

describe("siteMatcher", () => {
  it("auto-recognizes built-in active PT sites without manual configuration", () => {
    const hdsky = matchUrlToSite("https://hdsky.me/torrents.php", DEFAULT_EXTENSION_SETTINGS);
    expect(hdsky).not.toBeNull();
    expect(hdsky?.siteId).toBe("hdsky");
    expect(hdsky?.matchedOrigin).toBe("https://hdsky.me/");

    const mteam = matchUrlToSite("https://kp.m-team.cc/browse", DEFAULT_EXTENSION_SETTINGS);
    expect(mteam).not.toBeNull();
    expect(mteam?.siteId).toBe("mteam");
    expect(mteam?.hasUserInputSettingMeta).toBe(true);
  });

  it("returns null for non-PT websites", () => {
    expect(matchUrlToSite("https://github.com/pt-plugins/PT-depiler", DEFAULT_EXTENSION_SETTINGS)).toBeNull();
  });

  it("respects disabledHosts blacklist", () => {
    const settings: ExtensionSettings = {
      ...DEFAULT_EXTENSION_SETTINGS,
      disabledHosts: ["hdsky.me"],
    };
    expect(matchUrlToSite("https://hdsky.me/torrents.php", settings)).toBeNull();
  });

  it("supports custom mirror domain mapped to existing site or generic schema", () => {
    const settings: ExtensionSettings = {
      ...DEFAULT_EXTENSION_SETTINGS,
      customDomains: [
        { id: "1", host: "mirror.my-mteam.org", targetType: "site", targetId: "mteam" },
        { id: "2", host: "newpt.example.org", targetType: "schema", targetId: "NexusPHP", label: "NewPT" },
      ],
    };

    const m1 = matchUrlToSite("https://mirror.my-mteam.org/detail/123", settings);
    expect(m1?.siteId).toBe("mteam");
    expect(m1?.matchedOrigin).toBe("https://mirror.my-mteam.org/");

    const m2 = matchUrlToSite("https://newpt.example.org/torrents.php", settings);
    expect(m2?.genericSchema).toBe("NexusPHP");
    expect(m2?.siteName).toBe("NewPT");
  });

  it("falls back to pageUrl when linkUrl host is not matched", () => {
    const match = matchLinkToSite(
      "https://cdn.unrelated.example/file.torrent",
      "https://hdsky.me/details.php?id=12345",
      DEFAULT_EXTENSION_SETTINGS,
    );
    expect(match?.siteId).toBe("hdsky");
  });
});

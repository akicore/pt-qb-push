import { describe, expect, it } from "vitest";
import {
  extractMediaTitle,
  extractTorrentMediaTitle,
} from "../src/entries/content-script/app/mediaTitleExtractor.ts";

describe("extractMediaTitle", () => {
  it("extracts Western TV series titles before season/episode markers", () => {
    expect(extractMediaTitle("Breaking.Bad.S01.1080p.BluRay.x264-GROUP")).toBe("Breaking Bad");
    expect(extractMediaTitle("The.Walking.Dead.S11E01-E24.1080p.WEB-DL.H265")).toBe("The Walking Dead");
    expect(extractMediaTitle("The.Last.of.Us.S02E01.2025.2160p.WEB-DL.DDP5.1.Atmos.H.265-NTb")).toBe(
      "The Last of Us",
    );
    expect(extractMediaTitle("Game of Thrones S01-S08 2160p UHD BluRay Remux")).toBe("Game of Thrones");
    expect(extractMediaTitle("Severance.2022.S02.2160p.ATVP.WEB-DL.DDP5.1")).toBe("Severance");
    expect(extractMediaTitle("Stranger.Things.Season.4.2022.2160p.NF.WEB-DL")).toBe("Stranger Things");
    expect(extractMediaTitle("Show.Name.S01E01E02.1080p.WEB-DL")).toBe("Show Name");
    expect(extractMediaTitle("Friends.1994-2004.S01-S10.1080p.BluRay")).toBe("Friends");
    expect(extractMediaTitle("The.Bear.S03E01-10.1080p.HULU.WEB-DL")).toBe("The Bear");
    expect(extractMediaTitle("Show.Name.1x01.1080p.HDTV")).toBe("Show Name");
    expect(extractMediaTitle("Running.Man.E700.240414.1080p.WEB-DL")).toBe("Running Man");
    expect(extractMediaTitle("Show.Name.EP01-EP24.2024.1080p")).toBe("Show Name");
  });

  it("extracts movie and drama titles before year markers (including bracketed years)", () => {
    expect(extractMediaTitle("Dune.Part.Two.2024.2160p.UHD.BluRay.REMUX")).toBe("Dune Part Two");
    expect(extractMediaTitle("Oppenheimer (2023) 2160p UHD BluRay")).toBe("Oppenheimer");
    expect(extractMediaTitle("A.Complete.Unknown.2024.2160p.WEB-DL")).toBe("A Complete Unknown");
    expect(extractMediaTitle("The.Matrix.1999.2160p.UHD.BluRay")).toBe("The Matrix");
    expect(extractMediaTitle("Spider-Man.No.Way.Home.2021.2160p")).toBe("Spider-Man No Way Home");
    expect(extractMediaTitle("9-1-1.S08E01.1080p.WEB-DL")).toBe("9-1-1");
    expect(extractMediaTitle("The.Office.(US).2005.S01.1080p")).toBe("The Office (US)");
    expect(extractMediaTitle("Running.Man.20240512.1080p.WEB-DL")).toBe("Running Man");
  });

  it("preserves titles that start with or contain a year", () => {
    expect(extractMediaTitle("1917.2019.2160p.UHD.BluRay")).toBe("1917");
    expect(extractMediaTitle("1917.2160p.UHD.BluRay")).toBe("1917");
    expect(extractMediaTitle("2001.A.Space.Odyssey.1968.2160p.UHD.BluRay")).toBe("2001 A Space Odyssey");
    expect(extractMediaTitle("1883.S01.2021.2160p.WEB-DL")).toBe("1883");
    expect(extractMediaTitle("1923.S01-S02.2022-2025.2160p.WEB-DL")).toBe("1923");
    expect(extractMediaTitle("1984.1984.1080p.BluRay")).toBe("1984");
    expect(extractMediaTitle("Blade.Runner.2049.2017.2160p.UHD.BluRay")).toBe("Blade Runner 2049");
    expect(extractMediaTitle("2046.2004.1080p.BluRay")).toBe("2046");
    expect(extractMediaTitle("Wonder.Woman.1984.2020.2160p.UHD.BluRay")).toBe("Wonder Woman 1984");
    expect(extractMediaTitle("Wonder Woman 1984 (2020) 2160p")).toBe("Wonder Woman 1984");
    expect(extractMediaTitle("唐探1900.2025.2160p.WEB-DL")).toBe("唐探1900");
    expect(extractMediaTitle("大明王朝1566.2007.1080p.WEB-DL")).toBe("大明王朝1566");
  });

  it("extracts Chinese, bilingual, and anime PT titles accurately", () => {
    expect(extractMediaTitle("庆余年.Joy.of.Life.S02.2024.2160p.WEB-DL.H265")).toBe("庆余年 Joy of Life");
    expect(extractMediaTitle("庆余年S02.2024.2160p.WEB-DL")).toBe("庆余年");
    expect(extractMediaTitle("权力的游戏S01-S08全集.1080p")).toBe("权力的游戏");
    expect(extractMediaTitle("狂飙.2023.S01.4K.WEB-DL.H265.AAC")).toBe("狂飙");
    expect(extractMediaTitle("狂飙2023.4K.WEB-DL")).toBe("狂飙");
    expect(extractMediaTitle("三体 第1季 2023 2160p WEB-DL")).toBe("三体");
    expect(extractMediaTitle("凡人修仙传 第一季 2020 2160p")).toBe("凡人修仙传");
    expect(extractMediaTitle("唐朝诡事录之西行（2024）2160p WEB-DL")).toBe("唐朝诡事录之西行");
    expect(extractMediaTitle("[国剧] 漫长的季节 2023 4K WEB-DL")).toBe("漫长的季节");
    expect(extractMediaTitle("【4K】【国语】繁花.Blossoms.Shanghai.2023.S01.2160p")).toBe(
      "繁花 Blossoms Shanghai",
    );
    expect(extractMediaTitle("[ANi] 葬送的芙莉莲 / Sousou no Frieren - 01 [1080P][Baha][WEB-DL]")).toBe(
      "葬送的芙莉莲 / Sousou no Frieren",
    );
    expect(extractMediaTitle("[VCB-Studio] Violet Evergarden / 紫罗兰永恒花园 [Ma10p_1080p][x265_flac]")).toBe(
      "Violet Evergarden / 紫罗兰永恒花园",
    );
    expect(extractMediaTitle("第六感 1999 1080p BluRay")).toBe("第六感");
    expect(extractMediaTitle("第二十条 2024 2160p WEB-DL")).toBe("第二十条");
  });

  it("preserves acronyms, honorifics, decimals, and falls back to technical tags when year/season absent", () => {
    expect(extractMediaTitle("S.W.A.T.2017.S07.1080p.WEB-DL")).toBe("S.W.A.T");
    expect(extractMediaTitle("Agents.of.S.H.I.E.L.D.S07.1080p.WEB-DL")).toBe("Agents of S.H.I.E.L.D");
    expect(extractMediaTitle("Mr.Robot.S01-S04.2015-2019.1080p")).toBe("Mr. Robot");
    expect(extractMediaTitle("Dr.STONE.S03.2023.1080p")).toBe("Dr. STONE");
    expect(extractMediaTitle("Kaiju.No.8.S01.2024.1080p.WEB-DL")).toBe("Kaiju No. 8");
    expect(extractMediaTitle("007.No.Time.to.Die.2021.2160p.UHD.BluRay")).toBe("007 No Time to Die");
    expect(extractMediaTitle("2.5.Dimensional.Seduction.S01.2024.1080p")).toBe("2.5 Dimensional Seduction");
    expect(extractMediaTitle("A.Record.of.a.Mortals.Journey.S01.2020.2160p")).toBe(
      "A Record of a Mortals Journey",
    );
    expect(extractMediaTitle("The_Last_of_Us_S01_1080p")).toBe("The Last of Us");
    expect(extractMediaTitle("Movie.Without.Year.2160p.WEB-DL.H265")).toBe("Movie Without Year");
    expect(extractMediaTitle("流浪地球2.4K.WEB-DL.H265")).toBe("流浪地球2");
  });

  it("extracts from ITorrent with graceful fallback", () => {
    expect(
      extractTorrentMediaTitle({
        title: "Joy.of.Life.S02.2024.2160p.WEB-DL",
        subTitle: "庆余年 第二季",
      }),
    ).toBe("Joy of Life");

    expect(
      extractTorrentMediaTitle(
        { title: "" },
        "The.Bear.S03.2024.1080p.WEB-DL",
      ),
    ).toBe("The Bear");

    expect(
      extractTorrentMediaTitle({
        title: "",
        subTitle: "漫长的季节 2023 4K",
      }),
    ).toBe("漫长的季节");
  });
});

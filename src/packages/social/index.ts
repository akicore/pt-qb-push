import { parse as parseAnidb, build as buildAnidb } from "./entity/anidb.ts";
import { parse as parseDouban, build as buildDouban } from "./entity/douban.ts";
import { parse as parseImdb, build as buildImdb } from "./entity/imdb.ts";

export const supportSocialSite = ["imdb", "douban", "bangumi", "anidb", "tmdb", "tvdb", "tvmaze", "mal"] as const;
export type TSupportSocialSite = (typeof supportSocialSite)[number];
export type TSupportSocialSite$1 = TSupportSocialSite;

function matchRegex(pattern: RegExp) {
  return (query: string): string => {
    if (!query) return "";
    const s = String(query).trim();
    const m = s.match(pattern);
    if (m) return m[1];
    return /^\d+$/.test(s) ? s : "";
  };
}

export const socialParseUrlMap: Record<TSupportSocialSite, (query: string) => string> = {
  imdb: parseImdb,
  douban: parseDouban,
  anidb: parseAnidb,
  bangumi: matchRegex(/(?:https?:\/\/)?(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/(\d+)/),
  tmdb: matchRegex(/(?:https?:\/\/)?(?:www\.)?themoviedb\.org\/(?:movie|tv)\/(\d+)/),
  tvdb: matchRegex(/(?:https?:\/\/)?(?:www\.)?thetvdb\.com\/.*?(?:id=|\/)(\d+)/),
  tvmaze: matchRegex(/(?:https?:\/\/)?(?:www\.)?tvmaze\.com\/shows\/(\d+)/),
  mal: matchRegex(/(?:https?:\/\/)?myanimelist\.net\/(?:anime|manga)\/(\d+)/),
};

export const socialBuildUrlMap: Record<TSupportSocialSite, (id: string) => string> = {
  imdb: buildImdb,
  douban: buildDouban,
  anidb: buildAnidb,
  bangumi: (id: string) => `https://bgm.tv/subject/${id}`,
  tmdb: (id: string) => `https://www.themoviedb.org/movie/${id}`,
  tvdb: (id: string) => `https://thetvdb.com/?tab=series&id=${id}`,
  tvmaze: (id: string) => `https://www.tvmaze.com/shows/${id}`,
  mal: (id: string) => `https://myanimelist.net/anime/${id}`,
};

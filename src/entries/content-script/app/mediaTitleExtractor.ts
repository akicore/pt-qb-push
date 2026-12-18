import type { ITorrent } from "@ptd/site";

const MIN_RELEASE_YEAR = 1900;
const CJK_CHAR_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const SEP_BEFORE_RE = /[\s._\-\[\(【（/\\|]/;
const SEP_AFTER_RE = /[\s._\-\]\)】）/\\|,，;；:：]/;

// 常见前导发布组/分类标签，如 [国剧]、【完结】、【4K】【国语】、[ANi]
const LEADING_BRACKET_TAGS_RE = /^(?:\s*(?:\[[^\]\r\n]{1,40}\]|【[^】\r\n]{1,40}】)\s*)+/;

// 仅在包含明确技术/压制/字幕标识时用于截断的方括号块（如 [1080P]、[Ma10p_1080p]、[WebRip 1080p]）
const TECH_BRACKET_RE =
  /[\[【][^\]】\r\n]*(?:2160p|1080[pi]|720p|480p|[48]K|UHD|WEB-?DL|WEBRip|Blu-?Ray|BDRip|BDMV|Remux|HDTV|DVDRip|HEVC|AVC|x26[45]|H\.?26[45]|10bit|Ma10p|Hi10p|FLAC|AAC|DDP|Atmos|CHT|CHS|简繁|双语|字幕|Baha)[^\]】\r\n]*[\]】]/gi;

// 高优先级截断模式：季/集标识（不含年份，年份单独做智能判定）
const SEASON_EPISODE_PATTERNS: RegExp[] = [
  // S01 / S1 / S11 / S01E01 / S01E01E02 / S01E01-E10 / S01-S08 / S01-08 / S01.E01 / S01SP1 / S01D1
  /(?:^|[\s._\-\[\(【（/\\|]|(?<=[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]))([\[\(【（]?\s*S\d{1,2}(?:[.\-_~]?(?:E\d{1,4}(?:[.\-_~]?E?\d{1,4})*|S\d{1,2}|D\d{1,2}|SP\d*|OVA|Specials?|[\-_~]\d{1,2}))?)(?=$|[\s._\-\]\)】）/\\|]|(?=[\u4e00-\u9fff]))/gi,
  // Season 1 / Season.04 / Seasons 1-8 / Season One
  /(?:^|[\s._\-\[\(【（/\\|]|(?<=[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]))([\[\(【（]?\s*Seasons?[\s._\-]*(?:\d{1,2}(?:[\-_~]\d{1,2})?|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|I{1,3}|IV|V|VI{0,3}))(?=$|[\s._\-\]\)】）/\\|])/gi,
  // 中文季/集：第1季、第一季、第1-3季、第01集、全12集、全集、更至第5集
  /(?:^|[\s._\-\[\(【（/\\|]|(?<=[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7afA-Za-z0-9]))([\[\(【（]?\s*(?:第[一二三四五六七八九十百千万\d]+(?:[\-~至到][一二三四五六七八九十百千万\d]+)?[季辑集期话話]|全(?:[一二三四五六七八九十\d]+[季集话話期]|集)|更新?至(?:第)?\d+[集话話期]?))(?=$|[\s._\-\]\)】）/\\|]|(?=[\u4e00-\u9fff]))/gi,
  // EP01 / EP01-EP24 / EP01-24 / Ep.01
  /(?:^|[\s._\-\[\(【（/\\|]|(?<=[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]))([\[\(【（]?\s*EP\.?\d{1,4}(?:[\-_~](?:EP\.?)?\d{1,4})?)(?=$|[\s._\-\]\)】）/\\|])/gi,
  // E01 / E700 / E01-E12（至少两位数字，避免误伤 Wall-E / Formula E 等）
  /(?:^|[\s._\-\[\(【（/\\|]|(?<=[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]))([\[\(【（]?\s*E\d{2,4}(?:[\-_~]E?\d{2,4})?)(?=$|[\s._\-\]\)】）/\\|])/gi,
  // 1x01 / 02x12
  /(?:^|[\s._\-\[\(【（/\\|])(\d{1,2}x\d{2,3}(?:[\-_~]\d{2,3})?)(?=$|[\s._\-\]\)】）/\\|])/gi,
  // 8 位发布日期（综艺/体育/新闻常见，如 20240512）
  /(?:^|[\s._\-\[\(【（/\\|])((?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))(?=$|[\s._\-\]\)】）/\\|])/g,
  // 番剧常见 " - 01 [1080P]" 或 " - 01-25 [WebRip]"
  /(\s+[-–—]\s+\d{1,3}(?:v\d)?(?:[\-~]\d{1,3})?)(?=\s*(?:[\[【\(]|$))/gi,
];

// 次级截断模式：分辨率、来源、编码等明确技术参数（无年份/季数时兜底，且不会误伤正常英文词）
const TECHNICAL_TAG_RE =
  /(?:^|[\s._\-\[\(【（/\\|]|(?<=[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]))([\[\(【（]?\s*(?:(?:2160|1080|720|576|480)[pi]|[48]K|UHD|Blu-?Ray|BDRip|BDMV|BDISO|BDREMUX|REMUX|WEB-?DL|WEBRip|HDTV(?:Rip)?|DVDRip|HDRip|MiniBD|HEVC|AVC|x26[45]|H\.?26[45]|AV1|HDR10\+?|DoVi|Dolby\.?Vision|10bit|8bit|60fps|120fps|DDP\d\.\d|DD\d\.\d|DTS(?:-?HD)?|TrueHD|Atmos|FLAC|LPCM|AAC\d?(?:\.\d)?|AC3))(?=$|[\s._\-\]\)】）/\\|])/gi;

const HONORIFIC_RE = /\b(Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs)\.(?=\s|[A-Za-z0-9])/g;
const NUMBER_ABBR_RE = /\b(No)\.(?=\s*\d)/g;
const INITIALISM_RE = /(?<![A-Za-z])(?:[A-Z]\.)+[A-Z](?![A-Za-z])/g;

function getMaxReleaseYear(): number {
  return new Date().getFullYear() + 2;
}

function stripLeadingBracketTags(input: string): string {
  const current = input.trim();
  const match = current.match(LEADING_BRACKET_TAGS_RE);
  if (!match) return current;
  const remainder = current.slice(match[0].length).trim();
  // 只有剥离连续前导标签后仍有实际正文时才剥离，避免把本身放在方括号里的标题清空
  return remainder || current;
}

function hasNonEmptyPrefix(str: string, cutIndex: number): boolean {
  const prefix = str.slice(0, cutIndex).replace(/[\s._\-\[\(【（/\\|:：,，]+$/g, "").trim();
  return prefix.length > 0;
}

function adjustCutIndexForOpeningBracket(str: string, index: number): number {
  let pos = index;
  while (pos > 0 && /\s/.test(str[pos - 1])) {
    pos--;
  }
  // 如果匹配内容本身紧跟开括号，把开括号也一并截掉，例如 "Oppenheimer (2023)"
  if (pos > 0 && /[\(\[（【]/.test(str[pos - 1])) {
    pos--;
  }
  return pos;
}

/**
 * 查找最合理的年份截断位置：
 * - 仅接受 1900 ~ 当前年份+2（避开大明王朝1566、银翼杀手2049、赛博朋克2077 等片名内年份）
 * - 跳过位于标题开头的年份（如 1917、2001 A Space Odyssey、1883、1923）
 * - 若一个非括号包裹的年份后紧跟另一个独立合法年份（非连字符年份区间），认为前者属于片名（如 Wonder Woman 1984 2020、唐探1900 2025）
 */
function findYearCutIndex(str: string, maxYear: number): number | null {
  interface YearCandidate {
    year: number;
    rawStart: number;
    cutStart: number;
    end: number;
    wrapped: boolean;
  }

  const candidates: YearCandidate[] = [];
  const yearRe = /\d{4}/g;
  let m: RegExpExecArray | null;

  while ((m = yearRe.exec(str)) !== null) {
    const year = Number(m[0]);
    if (year < MIN_RELEASE_YEAR || year > maxYear) continue;

    const start = m.index;
    const end = start + 4;
    const prevChar = start > 0 ? str[start - 1] : "";
    const nextChar = end < str.length ? str[end] : "";

    // 前置边界：开头、常见分隔符或紧接中日韩文字（如 "庆余年2024"）
    const validBefore = start === 0 || SEP_BEFORE_RE.test(prevChar) || CJK_CHAR_RE.test(prevChar);
    // 后置边界：结尾、常见分隔符、或年份区间如 "1994-2004"、"2020~2024"
    const validAfter =
      end === str.length ||
      SEP_AFTER_RE.test(nextChar) ||
      nextChar === "~" ||
      nextChar === "–" ||
      nextChar === "—" ||
      nextChar === "年";

    if (!validBefore || !validAfter) continue;

    const wrapped = /[\(\[（【]/.test(prevChar) && /[\)\]）】]/.test(nextChar);
    const cutStart = wrapped ? start - 1 : adjustCutIndexForOpeningBracket(str, start);

    candidates.push({
      year,
      rawStart: start,
      cutStart,
      end,
      wrapped,
    });
  }

  for (let i = 0; i < candidates.length; i++) {
    const curr = candidates[i];
    if (!hasNonEmptyPrefix(str, curr.cutStart)) {
      continue;
    }

    // 检查是否属于 "Wonder Woman 1984 2020" / "唐探1900.2025" / "Wonder Woman 1984 (2020)" 这类“片名含年份 + 发行年份”
    if (!curr.wrapped && i + 1 < candidates.length) {
      const next = candidates[i + 1];
      const between = str.slice(curr.end, next.rawStart);
      const isYearRange = /^[\s]*[-–—~至到][\s]*$/.test(between);
      const isImmediatelyFollowedByReleaseYear = /^[\s._]*[\(\[（【]?[\s]*$/.test(between);
      if (!isYearRange && isImmediatelyFollowedByReleaseYear) {
        continue;
      }
    }

    return curr.cutStart;
  }

  return null;
}

function findPatternCutIndex(str: string, regex: RegExp): number | null {
  regex.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(str)) !== null) {
    // 定位第一个捕获组在原字符串中的精确起点
    const token = m[1] ?? m[0];
    const tokenOffset = m[0].indexOf(token);
    const rawCut = m.index + (tokenOffset >= 0 ? tokenOffset : 0);
    const cutIndex = adjustCutIndexForOpeningBracket(str, rawCut);

    if (hasNonEmptyPrefix(str, cutIndex)) {
      return cutIndex;
    }
  }
  return null;
}

function cleanExtractedTitle(raw: string): string {
  let title = raw.trim();

  // 去掉截断残留的尾部括号、连接符、标点
  title = title.replace(/[\s._\-\[\(【（/\\|:：,，·]+$/g, "").trim();

  // 下划线统一视作空格分隔
  title = title.replace(/_/g, " ");

  // 将点分隔转换为空格，同时保护缩写（S.W.A.T / S.H.I.E.L.D / E.T）、小数（2.5）和称谓（Mr. / Dr.）
  if (title.includes(".")) {
    const protectedTokens: string[] = [];
    const stash = (value: string): string => {
      const idx = protectedTokens.length;
      protectedTokens.push(value);
      return `\u0000${idx}\u0000`;
    };

    title = title.replace(INITIALISM_RE, (m) => stash(m));
    title = title.replace(/(?<=\d)\.(?=\d)/g, () => stash("."));
    title = title.replace(HONORIFIC_RE, (_, word: string) => `${stash(`${word}.`)} `);
    title = title.replace(NUMBER_ABBR_RE, (_, word: string) => `${stash(`${word}.`)} `);
    title = title.replace(/\./g, " ");
    title = title.replace(/\u0000(\d+)\u0000/g, (_, idx) => protectedTokens[Number(idx)] ?? "");
  }

  // 合并多余空白，并再次清理尾部多余分隔符
  title = title
    .replace(/\s+/g, " ")
    .replace(/[\s\-/|·:：,，]+$/g, "")
    .trim();

  return title;
}

/**
 * 从 PT 种子标题中提取剧名 / 影片名。
 * 规则：保留标题前半段，优先在年份或季/集标识（如 2024、S01、S11、Season 1、第1季、EP01 等）处截断，
 * 无年份与季数时回退到分辨率/来源/编码等技术标签处截断，并清理点号与残留符号。
 */
export function extractMediaTitle(rawTitle: string): string {
  if (!rawTitle) return "";

  const normalized = rawTitle.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return "";

  const work = stripLeadingBracketTags(normalized);
  const maxYear = getMaxReleaseYear();

  const cutCandidates: number[] = [];

  const yearCut = findYearCutIndex(work, maxYear);
  if (yearCut !== null) {
    cutCandidates.push(yearCut);
  }

  for (const pattern of SEASON_EPISODE_PATTERNS) {
    const cut = findPatternCutIndex(work, pattern);
    if (cut !== null) {
      cutCandidates.push(cut);
    }
  }

  const techCut = findPatternCutIndex(work, TECHNICAL_TAG_RE);
  if (techCut !== null) {
    cutCandidates.push(techCut);
  }

  const bracketTechCut = findPatternCutIndex(work, TECH_BRACKET_RE);
  if (bracketTechCut !== null) {
    cutCandidates.push(bracketTechCut);
  }

  const bestCut = cutCandidates.length > 0 ? Math.min(...cutCandidates) : work.length;
  const sliced = work.slice(0, bestCut);
  const cleaned = cleanExtractedTitle(sliced);

  if (cleaned) {
    return cleaned;
  }

  // 极端退化标题（例如标题完全以 S01E01 开头）兜底返回清理后的原串
  return cleanExtractedTitle(work) || normalized;
}

/**
 * 从 MatchedListRow 的种子数据或 DOM 锚点回退获取原始标题并提取剧名。
 */
export function extractTorrentMediaTitle(torrent: Partial<ITorrent>, fallbackText?: string): string {
  const source = (torrent.title || "").trim() || (fallbackText || "").trim() || (torrent.subTitle || "").trim();
  return extractMediaTitle(source);
}

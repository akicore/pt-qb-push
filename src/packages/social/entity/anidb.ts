const anidbUrlPattern = /(?:https?:\/\/)?(?:www\.)?anidb\.net\/(?:a|anime\/)(\d+)/;

export function build(id: string): string {
  return `https://anidb.net/anime/${id}`;
}

export function parse(query: string): string {
  if (!query) return "";
  const s = String(query).trim();
  const m = s.match(anidbUrlPattern);
  if (m) return m[1];
  return /^\d+$/.test(s) ? s : "";
}

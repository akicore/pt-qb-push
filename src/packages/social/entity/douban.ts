const doubanUrlPattern = /^(?:https?:\/\/)?(?:movie\.|www\.)?douban\.com\/subject\/(\d+)\/?/;

export function build(id: string): string {
  return `https://movie.douban.com/subject/${id}/`;
}

export function parse(query: string): string {
  if (!query) return "";
  const s = String(query).trim();
  const m = s.match(doubanUrlPattern);
  if (m) return m[1];
  return /^\d+$/.test(s) ? s : "";
}

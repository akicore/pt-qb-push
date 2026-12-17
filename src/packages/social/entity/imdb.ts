const imdbUrlPattern = /^(?:https?:\/\/)?(?:www\.)?imdb\.com\/title\/(tt\d+)\/?/;

export function build(id: string): string {
  return `https://www.imdb.com/title/${id}/`;
}

export function parse(query: string | number | undefined): string {
  if (typeof query !== "undefined") {
    let q = String(query).trim();
    const m = q.match(imdbUrlPattern);
    if (m) return m[1];
    if (/^tt(\d+)/.test(q)) {
      q = q.replace(/^tt(\d+)/, "$1");
    }
    if (/^\d+$/.test(q)) {
      return "tt" + (q.length < 7 ? q.padStart(7, "0") : q);
    }
    return q;
  }
  return "";
}

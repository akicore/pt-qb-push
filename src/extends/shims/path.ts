export function normalize(input: string): string {
  if (input.length === 0) return ".";

  const isAbsolute = input.charCodeAt(0) === 47;
  const trailingSeparator = input.charCodeAt(input.length - 1) === 47;

  const segments: string[] = [];
  for (const segment of input.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length > 0 && segments[segments.length - 1] !== "..") segments.pop();
      else if (!isAbsolute) segments.push("..");
      continue;
    }
    segments.push(segment);
  }

  if (segments.length === 0) return isAbsolute ? "/" : trailingSeparator ? "./" : ".";

  const joined = segments.join("/");
  const result = isAbsolute ? `/${joined}` : joined;
  return trailingSeparator ? `${result}/` : result;
}

export function join(...segments: string[]): string {
  let joined = "";
  for (const segment of segments) {
    if (segment.length === 0) continue;
    joined = joined === "" ? segment : `${joined}/${segment}`;
  }
  return joined === "" ? "." : normalize(joined);
}

export const sep = "/";
export const delimiter = ":";

export default { join, normalize, sep, delimiter };

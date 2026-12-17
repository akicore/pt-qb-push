export function stringifyQuery(obj: Record<string, any>): string {
  const params = new URLSearchParams();

  const append = (key: string, value: unknown) => {
    params.append(key, value === null || value === undefined ? "" : String(value));
  };

  for (const [key, value] of Object.entries(obj)) {
    if (key === "") continue;
    if (Array.isArray(value)) {
      value.forEach((item, index) => append(`${key}[${index}]`, item));
    } else {
      append(key, value);
    }
  }

  return params.toString();
}

export function decodePercent(str: string, charset?: string): string {
  const normalized = (charset ?? "").toLowerCase().replace(/-/g, "");
  if (normalized === "" || normalized === "utf8") {
    return decodeURIComponent(str);
  }

  const toAsciiChar = (byte: number) => (byte < 0x80 ? String.fromCharCode(byte) : "\uFFFD");

  let result = "";
  for (let i = 0; i < str.length; ) {
    if (str[i] === "%") {
      const byte = parseInt(str.substring(i + 1, i + 3), 16) || 0;
      result += toAsciiChar(byte);
      i += 3;
    } else {
      result += toAsciiChar(str.charCodeAt(i) & 0xff);
      i += 1;
    }
  }
  return result;
}

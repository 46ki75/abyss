export function webUrl(value: string, allowHttp = false) {
  return parseWebUrl(value, allowHttp)?.href;
}

export function parseWebUrl(value: string, allowHttp = false, base?: string) {
  try {
    const url = new URL(value, base);
    if (url.protocol === "https:" || (allowHttp && url.protocol === "http:")) {
      return url;
    }
  } catch {
    return undefined;
  }
}

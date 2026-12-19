export function webUrl(value: string, allowHttp = false) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || (allowHttp && url.protocol === "http:")) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}

export function webUrl(value: string, allowHttp = false) {
  const url = URL.parse(value);
  if (
    url &&
    (url.protocol === "https:" || (allowHttp && url.protocol === "http:"))
  ) {
    return url.href;
  }
}

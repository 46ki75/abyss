import type { components } from "../openapi/schema";

const untagged = { id: "__untagged__", name: "Untagged", color: "#868e9c" };

function webUrl(value: string, allowHttp = false) {
  const url = URL.parse(value);
  if (
    url &&
    (url.protocol === "https:" || (allowHttp && url.protocol === "http:"))
  ) {
    return url.href;
  }
}

export function mapBookmark(
  bookmark: components["schemas"]["BookmarkResponse"],
) {
  const icon = bookmark.favicon;
  return {
    id: bookmark.id,
    label: bookmark.name.trim() || bookmark.url.trim() || "No Title",
    url: webUrl(bookmark.url, true),
    editUrl: webUrl(bookmark.notion_url),
    image: icon ? webUrl(icon) : undefined,
    emoji: icon && /^\p{RGI_Emoji}$/v.test(icon) ? icon : undefined,
    favorite: bookmark.favorite,
    tag: bookmark.tag ?? untagged,
  };
}

export type BookmarkItem = ReturnType<typeof mapBookmark>;

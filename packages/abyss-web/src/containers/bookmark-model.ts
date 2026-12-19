import type { components } from "../openapi/schema";
import { webUrl } from "../web-url";

const untagged = { id: "__untagged__", name: "Untagged", color: "#868e9c" };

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

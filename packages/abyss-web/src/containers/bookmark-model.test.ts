import { expect, test } from "vitest";
import { bookmark } from "../../tests/bookmark";
import { mapBookmark } from "./bookmark-model";

test("prefers a trimmed name, then the URL, then a placeholder", () => {
  expect(mapBookmark({ ...bookmark, name: "  Solid  " }).label).toBe("Solid");
  expect(mapBookmark({ ...bookmark, name: " " }).label).toBe(bookmark.url);
  const empty = mapBookmark({ ...bookmark, name: "", url: "", tag: null });
  expect(empty.label).toBe("No Title");
  expect(empty.url).toBeUndefined();
  expect(empty.tag.name).toBe("Untagged");
});

test("allows HTTP destinations but requires HTTPS for images and edit links", () => {
  const url = "http://example.test/";
  const item = mapBookmark({ ...bookmark, url, favicon: url, notion_url: url });
  expect(item.url).toBe(url);
  expect(item.image).toBeUndefined();
  expect(item.editUrl).toBeUndefined();

  const secure = mapBookmark({
    ...bookmark,
    favicon: "https://example.test/icon.png",
  });
  expect(secure.image).toBe("https://example.test/icon.png");
  expect(secure.editUrl).toBe(bookmark.notion_url);
});

test.each(["javascript:alert(1)", "data:text/html,hi", "/relative"])(
  "rejects %s for all navigation and images",
  (url) => {
    const item = mapBookmark({
      ...bookmark,
      url,
      favicon: url,
      notion_url: url,
    });
    expect(item.url).toBeUndefined();
    expect(item.image).toBeUndefined();
    expect(item.editUrl).toBeUndefined();
  },
);

test("recognizes a single emoji, including joined sequences, but not icon names", () => {
  expect(mapBookmark({ ...bookmark, favicon: "👩‍💻" }).emoji).toBe("👩‍💻");
  expect(mapBookmark({ ...bookmark, favicon: "globe" }).emoji).toBeUndefined();
});

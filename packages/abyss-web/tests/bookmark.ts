import type { components } from "../src/openapi/schema";

export const bookmark: components["schemas"]["BookmarkResponse"] = {
  id: "a",
  name: "SolidJS",
  url: "https://solid.example/",
  favicon: null,
  tag: { id: "dev", name: "Development", color: "#6987b8" },
  nsfw: false,
  favorite: true,
  notion_url: "https://notion.example/a",
};

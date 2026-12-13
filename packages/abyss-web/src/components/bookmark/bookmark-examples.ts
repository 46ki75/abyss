import { mapBookmark } from "../../containers/bookmark-model";

const development = { id: "dev", name: "Development", color: "#6987b8" };
const tools = { id: "tools", name: "Tools", color: "#59b57c" };

export const examples = [
  { id: "rust", name: "Rust", favicon: "🦀", tag: development, favorite: true },
  {
    id: "solid",
    name: "SolidJS",
    favicon: null,
    tag: development,
    favorite: false,
  },
  {
    id: "vite",
    name: "Vite",
    favicon: "⚡",
    tag: development,
    favorite: false,
  },
  {
    id: "calendar",
    name: "Calendar",
    favicon: "📅",
    tag: tools,
    favorite: true,
  },
  { id: "notes", name: "Notes", favicon: "📝", tag: tools, favorite: false },
  { id: "maps", name: "Maps", favicon: "🗺️", tag: null, favorite: false },
].map((record) =>
  mapBookmark({
    ...record,
    nsfw: false,
    url: `https://${record.id}.example/`,
    notion_url: `https://notion.example/${record.id}`,
  }),
);

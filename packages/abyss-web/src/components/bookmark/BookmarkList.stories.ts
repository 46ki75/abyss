import { expect } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { BookmarkList } from "./BookmarkList";
import { examples } from "./bookmark-examples";

const meta = {
  title: "Bookmarks/BookmarkList",
  component: BookmarkList,
  tags: ["autodocs"],
  args: { bookmarks: examples },
} satisfies Meta<typeof BookmarkList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Grouped: Story = {};
export const NoFavorites: Story = {
  args: { bookmarks: examples.filter((item) => !item.favorite) },
};
export const Search: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("searchbox"), "maps");
    const results = canvas.getByRole("group", { name: "Search results" });
    await expect(results).toHaveTextContent("Maps");
  },
};

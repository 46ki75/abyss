import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { Bookmark } from "./Bookmark";
import { examples } from "./bookmark-examples";

const meta = {
  title: "Bookmarks/Bookmark",
  component: Bookmark,
  tags: ["autodocs"],
  args: { item: examples[0], primary: false },
} satisfies Meta<typeof Bookmark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Favorite: Story = {};
export const FirstResult: Story = { args: { primary: true } };
export const WithoutIcon: Story = { args: { item: examples[1] } };
export const LongTitle: Story = {
  args: { item: { ...examples[0], label: "The Rust Programming Language" } },
};
export const WithoutDestination: Story = {
  args: { item: { ...examples[1], url: undefined } },
};

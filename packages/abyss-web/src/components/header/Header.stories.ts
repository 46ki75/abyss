import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { Header } from "./Header";

const meta = {
  title: "Layout/Header",
  component: Header,
  tags: ["autodocs"],
  parameters: { fullWidth: true },
  args: { current: "Bookmarks" },
} satisfies Meta<typeof Header>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

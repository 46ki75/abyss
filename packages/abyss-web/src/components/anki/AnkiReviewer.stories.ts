import { expect, fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import example from "../../../../../crates/abyss-http-api-rust/tests/fixtures/anki.json";
import { paletteCard } from "../../../tests/anki";
import { AnkiReviewer } from "./AnkiReviewer";

const meta = {
  title: "Anki/AnkiReviewer",
  component: AnkiReviewer,
  tags: ["autodocs"],
  args: { blocks: example, onRate: fn() },
} satisfies Meta<typeof AnkiReviewer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Question: Story = {};

export const NotionColors: Story = {
  args: { blocks: paletteCard() },
};

export const Answer: Story = {
  play: async ({ canvas, userEvent, args }) => {
    canvas.getByRole("button", { name: "Show answer" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("region", { name: "Back" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Correct" }));
    await expect(args.onRate).toHaveBeenCalledWith(4);
  },
};

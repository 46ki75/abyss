import { expect, fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { EnglishPhrase } from "./EnglishPhrase";

const meta = {
  title: "English phrases/EnglishPhrase",
  component: EnglishPhrase,
  tags: ["autodocs"],
  args: {
    text: "Small steps make reliable systems.",
    tts: null,
    onAutoplayTtsChange: fn(),
    onNext: fn(),
  },
  argTypes: {
    tts: { control: "text", description: "Audio URL for replay and autoplay" },
  },
} satisfies Meta<typeof EnglishPhrase>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PlainText: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const autoplay = canvas.getByRole("switch", { name: "Autoplay TTS" });
    await expect(autoplay).not.toBeChecked();
    await userEvent.click(autoplay);
    await expect(args.onAutoplayTtsChange).toHaveBeenCalledWith(true);
    await userEvent.keyboard(" ");
    await expect(autoplay).not.toBeChecked();
    await expect(args.onAutoplayTtsChange).toHaveBeenLastCalledWith(false);
    await userEvent.keyboard("{ArrowRight}");
    await expect(args.onNext).toHaveBeenCalledOnce();
  },
};

export const RichText: Story = {
  args: {
    spec: {
      root: "root",
      elements: {
        root: { type: "Column", props: {}, children: ["phrase"] },
        phrase: { type: "Paragraph", props: {}, children: ["start", "end"] },
        start: {
          type: "RichText",
          props: { text: "Small steps", decoration: ["bold"] },
        },
        end: {
          type: "RichText",
          props: { text: " make reliable systems.", decoration: ["italic"] },
        },
      },
    },
  },
};

export const SinglePhrase: Story = { args: { onNext: undefined } };

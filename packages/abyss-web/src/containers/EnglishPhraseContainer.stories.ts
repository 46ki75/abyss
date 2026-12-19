import { fn } from "storybook/test";
import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { EnglishPhraseContainer } from "./EnglishPhraseContainer";

const meta = {
  title: "English phrases/EnglishPhraseContainer",
  component: EnglishPhraseContainer,
  tags: ["autodocs"],
  args: { phrase: { text: "Could you say that again?", onNext: fn() } },
} satisfies Meta<typeof EnglishPhraseContainer>;

export default meta;
export const WithRecorder: StoryObj<typeof meta> = {};

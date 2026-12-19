import type { Meta, StoryObj } from "storybook-solidjs-vite";
import { VoiceRecorder } from "./VoiceRecorder";

const meta = {
  title: "Audio/VoiceRecorder",
  component: VoiceRecorder,
  tags: ["autodocs"],
} satisfies Meta<typeof VoiceRecorder>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

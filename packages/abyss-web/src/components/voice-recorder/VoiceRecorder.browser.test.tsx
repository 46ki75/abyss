import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { holdActivationKey } from "../../../tests/keyboard";
import { VoiceRecorder } from "./VoiceRecorder";

test.each(["Enter", "Space"] as const)(
  "holding %s on Stop cannot restart capture after playback becomes available",
  async (key) => {
    const context = new AudioContext();
    const source = context.createMediaStreamDestination();
    const tone = context.createOscillator();
    tone.connect(source);
    tone.start();
    using microphone = vi
      .spyOn(navigator.mediaDevices, "getUserMedia")
      .mockResolvedValueOnce(source.stream)
      .mockResolvedValue(context.createMediaStreamDestination().stream);
    try {
      const view = render(() => <VoiceRecorder />);
      const button = view.getByRole("button", { name: "Start recording" });
      button.focus();
      await userEvent.keyboard("{Enter}");
      await view.findByRole("button", { name: "Stop recording" });

      await holdActivationKey(key, async () => {
        // Space clicks on release. End the stream while it is held.
        if (key === "Space")
          source.stream.getTracks().forEach((track) => track.stop());
        await view.findByLabelText("Recorded audio");
        expect(source.stream.active).toBe(false);
        expect(document.activeElement).toBe(button);
      });
      expect(microphone).toHaveBeenCalledOnce();
      expect(view.getByLabelText("Recorded audio")).toBeTruthy();
      expect(button.getAttribute("aria-label")).toBe("Start recording");
      expect(button.matches(":active")).toBe(false);
      await userEvent.keyboard(`[${key}]`);
      await view.findByRole("button", { name: "Stop recording" });
      expect(microphone).toHaveBeenCalledTimes(2);
    } finally {
      await context.close();
    }
  },
);

test("replacing focused playback transfers focus to Stop recording", async () => {
  const context = new AudioContext();
  const first = context.createMediaStreamDestination();
  const replacement = context.createMediaStreamDestination();
  const tone = context.createOscillator();
  tone.connect(first);
  tone.start();
  const permission = Promise.withResolvers<MediaStream>();
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockResolvedValueOnce(first.stream)
    .mockReturnValueOnce(permission.promise);
  try {
    const view = render(() => <VoiceRecorder />);
    const button = view.getByRole("button", { name: "Start recording" });
    button.focus();
    await userEvent.keyboard("[Space]");
    await view.findByRole("button", { name: "Stop recording" });
    await userEvent.keyboard("[Space]");
    const playback = await view.findByLabelText("Recorded audio");
    await userEvent.keyboard("[Space]");
    await view.findByText("Waiting for microphone access…");
    expect(microphone).toHaveBeenCalledTimes(2);
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(playback);
    permission.resolve(replacement.stream);
    await view.findByRole("button", { name: "Stop recording" });
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard("[Space]");
    await view.findByRole("button", { name: "Start recording" });
    expect(replacement.stream.active).toBe(false);
  } finally {
    await context.close();
  }
});

test("Space can stop recording after waiting for microphone permission", async () => {
  const permission = Promise.withResolvers<MediaStream>();
  using microphone = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockReturnValue(permission.promise);
  const context = new AudioContext();
  const { stream } = context.createMediaStreamDestination();
  try {
    const view = render(() => <VoiceRecorder />);
    const button = view.getByRole("button", { name: "Start recording" });
    button.focus();
    await userEvent.keyboard("[Space]");
    await view.findByText("Waiting for microphone access…");
    await userEvent.keyboard("[Space]");
    expect(microphone).toHaveBeenCalledOnce();
    permission.resolve(stream);
    await view.findByRole("button", { name: "Stop recording" });
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard("[Space]");
    await view.findByRole("button", { name: "Start recording" });
    expect(stream.active).toBe(false);
    expect(document.activeElement).toBe(button);
  } finally {
    await context.close();
  }
});

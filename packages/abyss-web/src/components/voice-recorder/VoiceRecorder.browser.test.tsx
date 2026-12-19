import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { VoiceRecorder } from "./VoiceRecorder";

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

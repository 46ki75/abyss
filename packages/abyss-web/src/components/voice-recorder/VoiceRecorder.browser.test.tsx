import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { VoiceRecorder } from "./VoiceRecorder";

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

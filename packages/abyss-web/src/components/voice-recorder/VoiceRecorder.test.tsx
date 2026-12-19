import { fireEvent, render } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { VoiceRecorder } from "./VoiceRecorder";

function mockMicrophone() {
  const stopTrack = vi.fn();
  const stream = { getTracks: () => [{ stop: stopTrack }] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  const recorders: Recorder[] = [];
  class Recorder {
    state: RecordingState = "inactive";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    onerror?: () => void;

    start() {
      this.state = "recording";
      recorders.push(this);
    }

    stop() {
      this.state = "inactive";
    }

    finish(text: string) {
      this.ondataavailable?.({
        data: new Blob([text], { type: "audio/webm" }),
      });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  return { getUserMedia, stream, stopTrack, recorders };
}

afterEach(() => vi.unstubAllGlobals());

test("a pointer click that began outside the recorder cannot request the microphone", () => {
  const { getUserMedia } = mockMicrophone();
  const view = render(() => <VoiceRecorder />);
  const start = view.getByRole("button", { name: "Start recording" });
  flush(() =>
    fireEvent.pointerDown(document.body, {
      pointerId: 1,
      isPrimary: true,
      button: 0,
    }),
  );
  fireEvent.pointerUp(document.body, { pointerId: 1 });
  fireEvent.click(start, { detail: 1 });
  expect(getUserMedia).not.toHaveBeenCalled();
});

test("records only on request and releases the microphone and local playback URL", async () => {
  const { getUserMedia, stopTrack, recorders } = mockMicrophone();
  using revoke = vi.spyOn(URL, "revokeObjectURL");
  const view = render(() => <VoiceRecorder />);
  expect(getUserMedia).not.toHaveBeenCalled();
  view.getByRole("button", { name: "Start recording" }).click();
  const stop = await view.findByRole<HTMLButtonElement>("button", {
    name: "Stop recording",
  });
  expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true });
  expect(
    view.getByText("Recording…").closest('[aria-live="polite"]'),
  ).not.toBeNull();
  flush(() => stop.click());
  expect(stop.getAttribute("aria-disabled")).toBe("true");
  expect(recorders[0].state).toBe("inactive");
  flush(() => recorders[0].finish("sample"));
  expect(stopTrack).toHaveBeenCalledOnce();
  const audio = view.getByLabelText<HTMLAudioElement>("Recorded audio");
  expect(audio.controls).toBe(true);
  expect(audio.autoplay).toBe(true);
  expect(audio.src).toMatch(/^blob:/);
  view.unmount();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(audio.src);
});

test("allows manual playback and releases the old clip and active capture on retry and unmount", async () => {
  const { recorders, stopTrack } = mockMicrophone();
  using revoke = vi.spyOn(URL, "revokeObjectURL");
  const view = render(() => <VoiceRecorder />);
  const start = view.getByRole("button", { name: "Start recording" });
  view.getByRole("checkbox", { name: "Autoplay recording" }).click();
  start.click();
  (await view.findByRole("button", { name: "Stop recording" })).click();
  flush(() => recorders[0].finish("sample"));
  const audio = view.getByLabelText<HTMLAudioElement>("Recorded audio");
  expect(audio.autoplay).toBe(false);
  expect(audio.controls).toBe(true);
  flush(() => fireEvent.error(audio));
  expect(view.getByRole("alert").textContent).toContain("Could not play");
  start.click();
  await view.findByRole("button", { name: "Stop recording" });
  expect(view.queryByRole("alert")).toBeNull();
  expect(view.queryByLabelText("Recorded audio")).toBeNull();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(audio.src);
  view.unmount();
  expect(recorders[1].state).toBe("inactive");
  expect(stopTrack).toHaveBeenCalledTimes(2);
});

test("a denied replacement recording leaves the previous clip available", async () => {
  const { recorders, getUserMedia } = mockMicrophone();
  using revoke = vi.spyOn(URL, "revokeObjectURL");
  const view = render(() => <VoiceRecorder />);
  const start = view.getByRole("button", { name: "Start recording" });
  start.click();
  (await view.findByRole("button", { name: "Stop recording" })).click();
  flush(() => recorders[0].finish("sample"));
  const audio = view.getByLabelText("Recorded audio");
  getUserMedia.mockRejectedValueOnce(
    new DOMException("Denied", "NotAllowedError"),
  );
  start.click();
  await view.findByRole("alert");
  expect(view.queryByLabelText("Recorded audio")).toBe(audio);
  expect(revoke).not.toHaveBeenCalled();
});

test("a held pointer cannot hide or block stopping newly granted capture", async () => {
  const { getUserMedia, stream, recorders } = mockMicrophone();
  const permission = Promise.withResolvers<typeof stream>();
  getUserMedia.mockReturnValue(permission.promise);
  const view = render(() => <VoiceRecorder />);
  const button = view.getByRole("button", { name: "Start recording" });
  flush(() => button.click());
  flush(() =>
    fireEvent.pointerDown(document.body, {
      pointerId: 1,
      isPrimary: true,
      button: 0,
    }),
  );
  permission.resolve(stream);
  await permission.promise;
  flush();
  expect(recorders[0].state).toBe("recording");
  expect(button.getAttribute("aria-label")).toBe("Stop recording");
  expect(view.getByText("Recording…")).toBeTruthy();
  flush(() => button.click());
  expect(recorders[0].state).toBe("inactive");
});

test("releases permission granted after unmount without starting capture", async () => {
  const { getUserMedia, stream, stopTrack, recorders } = mockMicrophone();
  const permission = Promise.withResolvers<typeof stream>();
  getUserMedia.mockReturnValue(permission.promise);
  const view = render(() => <VoiceRecorder />);
  const start = view.getByRole<HTMLButtonElement>("button", {
    name: "Start recording",
  });
  flush(() => start.click());
  expect(start.getAttribute("aria-disabled")).toBe("true");
  view.unmount();
  permission.resolve(stream);
  await permission.promise;
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(recorders).toHaveLength(0);
});

test("allows retry after denied access and reports empty or failed recordings", async () => {
  const { getUserMedia, recorders, stopTrack } = mockMicrophone();
  getUserMedia.mockRejectedValueOnce(
    new DOMException("Denied", "NotAllowedError"),
  );
  const view = render(() => <VoiceRecorder />);
  const start = view.getByRole("button", { name: "Start recording" });
  start.click();
  expect((await view.findByRole("alert")).textContent).toContain(
    "Check microphone permissions",
  );
  start.click();
  (await view.findByRole("button", { name: "Stop recording" })).click();
  flush(() => recorders[0].finish(""));
  expect(view.getByRole("alert").textContent).toContain("No audio");
  start.click();
  await view.findByRole("button", { name: "Stop recording" });
  flush(() => recorders[1].onerror?.());
  expect(view.getByRole("alert").textContent).toContain("Recording failed");
  expect(stopTrack).toHaveBeenCalledTimes(2);
  expect(view.queryByLabelText("Recorded audio")).toBeNull();
});

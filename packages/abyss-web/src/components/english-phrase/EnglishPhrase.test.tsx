import { fireEvent, render } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { EnglishPhrase } from "./EnglishPhrase";

const tts = "https://example.test/first.mp3";

test("shows the reference without recording or typing controls", () => {
  const [text, setText] = createSignal("  Good morning!\n");
  const view = render(() => <EnglishPhrase text={text()} />);
  const reference = view.getByRole("region", { name: "Reference text" });
  expect(reference.textContent).toBe(text());
  expect(view.queryByRole("region", { name: "Voice recorder" })).toBeNull();
  expect(view.queryByRole("textbox")).toBeNull();
  expect(view.queryByRole("switch", { name: "Typing mode" })).toBeNull();
  flush(() => setText("Good afternoon!"));
  expect(reference.textContent).toBe(text());
});

test("keeps opt-in autoplay available without audio and does not intercept unavailable actions", () => {
  const [source, setSource] = createSignal<string | null>();
  const view = render(() => <EnglishPhrase text="Hello" tts={source()} />);
  const toggle = view.getByRole<HTMLInputElement>("switch", {
    name: "Autoplay TTS",
  });
  expect(toggle.checked).toBe(false);
  flush(() => toggle.click());
  for (const value of [undefined, null, ""]) {
    flush(() => setSource(value));
    expect(view.container.querySelector("audio")).toBeNull();
    expect(view.queryByRole("button", { name: "Replay audio" })).toBeNull();
    expect(view.queryByRole("button", { name: "Next phrase" })).toBeNull();
    for (const key of ["ArrowUp", "w", "k", "ArrowRight", "d", "l"]) {
      expect(fireEvent.keyDown(document.body, { key })).toBe(true);
    }
  }
  flush(() => setSource(tts));
  expect(view.container.querySelector("audio")?.autoplay).toBe(true);
});

test("plays on opt-in, follows the parent preference and pauses replaced and unmounted clips", () => {
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  using pause = vi.spyOn(HTMLMediaElement.prototype, "pause");
  using load = vi.spyOn(HTMLMediaElement.prototype, "load");
  const [source, setSource] = createSignal(tts);
  const [autoplay, setAutoplay] = createSignal(false);
  const onChange = vi.fn((enabled: boolean) => setAutoplay(enabled));
  const view = render(() => (
    <EnglishPhrase
      text="Hello"
      tts={source()}
      autoplayTts={autoplay()}
      onAutoplayTtsChange={onChange}
    />
  ));
  const toggle = view.getByRole<HTMLInputElement>("switch", {
    name: "Autoplay TTS",
  });
  const first = view.container.querySelector("audio")!;
  expect(first.hidden).toBe(true);
  expect(first.preload).toBe("none");
  expect(first.autoplay).toBe(false);
  expect(play).not.toHaveBeenCalled();
  flush(() => toggle.click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  expect(play.mock.contexts).toEqual([first]);
  flush(() => setSource("https://example.test/second.mp3"));
  const second = view.container.querySelector("audio")!;
  expect(second).not.toBe(first);
  expect(pause.mock.contexts).toContain(first);
  expect(first.hasAttribute("src")).toBe(false);
  expect(load.mock.contexts).toContain(first);
  expect(second.autoplay).toBe(true);
  fireEvent.keyDown(document.body, { key: "k" });
  expect(play.mock.contexts.at(-1)).toBe(second);
  flush(() => setAutoplay(false));
  expect(toggle.checked).toBe(false);
  expect(second.autoplay).toBe(false);
  expect(pause.mock.contexts).toContain(second);
  pause.mockClear();
  view.unmount();
  expect(pause.mock.contexts).toContain(second);
  expect(second.hasAttribute("src")).toBe(false);
  expect(load.mock.contexts).toContain(second);
});

test("replays from the start and advances by button or shortcut, even after playback is blocked", () => {
  using play = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"))
    .mockResolvedValue();
  const onNext = vi.fn();
  const view = render(() => (
    <EnglishPhrase text="Hello" tts={tts} onNext={onNext} />
  ));
  const audio = view.container.querySelector("audio")!;
  const replay = view.getByRole("button", { name: "Replay audio" });
  const next = view.getByRole("button", { name: "Next phrase" });
  expect(replay.getAttribute("aria-keyshortcuts")).toBe("ArrowUp w k");
  expect(next.getAttribute("aria-keyshortcuts")).toBe("ArrowRight d l");
  for (const key of ["h", "a"]) {
    expect(fireEvent.keyDown(document.body, { key })).toBe(true);
  }
  for (const key of ["ArrowUp", "w", "k", "W", "K"]) {
    audio.currentTime = 5;
    expect(fireEvent.keyDown(document.body, { key })).toBe(false);
    expect(audio.currentTime).toBe(0);
  }
  audio.currentTime = 5;
  replay.click();
  expect(audio.currentTime).toBe(0);
  expect(play).toHaveBeenCalledTimes(6);
  next.click();
  for (const key of ["ArrowRight", "d", "l", "D", "L"]) {
    expect(fireEvent.keyDown(document.body, { key })).toBe(false);
  }
  expect(onNext).toHaveBeenCalledTimes(6);
  view.unmount();
  expect(fireEvent.keyDown(document.body, { key: "ArrowUp" })).toBe(true);
  expect(fireEvent.keyDown(document.body, { key: "d" })).toBe(true);
});

test("reports failed audio, reloads it on replay and scopes errors to the current clip", () => {
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  using load = vi
    .spyOn(HTMLMediaElement.prototype, "load")
    .mockImplementation(() => {});
  const [source, setSource] = createSignal(tts);
  const view = render(() => <EnglishPhrase text="Hello" tts={source()} />);
  const audio = view.container.querySelector("audio")!;
  Object.defineProperty(audio, "error", { value: { code: 4 } });
  flush(() => fireEvent.error(audio));
  expect(view.getByRole("alert").textContent).toContain("Could not play");
  fireEvent.keyDown(document.body, { key: "k" });
  expect(load).toHaveBeenCalledBefore(play);
  flush(() => fireEvent.playing(audio));
  expect(view.queryByRole("alert")).toBeNull();
  flush(() => fireEvent.error(audio));
  flush(() => setSource("https://example.test/second.mp3"));
  expect(view.queryByRole("alert")).toBeNull();
});

test("autoplay errors preserve the reading position but explicit replay errors are revealed", () => {
  using scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const view = render(() => (
    <EnglishPhrase text="Hello" tts={tts} autoplayTts />
  ));
  const audio = view.container.querySelector("audio")!;
  flush(() => fireEvent.error(audio));
  const alert = view.getByRole("alert");
  expect(scroll).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, { key: "w" });
  expect(play).toHaveBeenCalledOnce();
  flush(() => fireEvent.error(audio));
  expect(scroll.mock.contexts).toEqual([alert]);
});

test("respects editor and media controls, modifiers, repeats, composition and handled keys", () => {
  using play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const onNext = vi.fn();
  const view = render(() => (
    <>
      <input />
      <div contenteditable="true">
        <span>Editable</span>
      </div>
      <audio controls />
      <EnglishPhrase text="Hello" tts={tts} onNext={onNext} />
    </>
  ));
  for (const key of ["ArrowUp", "w", "k", "ArrowRight", "d", "l"]) {
    for (const target of [
      view.getByRole("textbox"),
      view.getByText("Editable"),
      view.container.querySelector("audio")!,
    ]) {
      expect(fireEvent.keyDown(target, { key })).toBe(true);
    }
    for (const options of [
      { ctrlKey: true },
      { metaKey: true },
      { altKey: true },
      { shiftKey: true },
      { repeat: true },
      { isComposing: true },
    ]) {
      expect(fireEvent.keyDown(document.body, { key, ...options })).toBe(true);
    }
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
    });
    event.preventDefault();
    fireEvent(document.body, event);
  }
  expect(onNext).not.toHaveBeenCalled();
  expect(play).not.toHaveBeenCalled();
});

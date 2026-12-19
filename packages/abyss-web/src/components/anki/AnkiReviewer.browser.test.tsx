import { render } from "@solidjs/testing-library";
import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { blocks } from "../../../tests/anki";
import { contrast } from "../../../tests/contrast";
import { tap, tapAt } from "../../../tests/pointer";
import { isCenterVisible } from "../../focus";
import { AnkiReviewer } from "./AnkiReviewer";

test.each([
  [390, 3],
  [390, 2],
  [320, 1],
  [1024, 3],
])(
  "audio controls remain operable at %i px (columns: %i)",
  async (width, count) => {
    await page.viewport(width, 740);
    const sample = blocks();
    const { elements } = sample.front;
    elements.audio = {
      type: "Audio",
      props: { src: "/clip.wav", title: "Practice" },
    };
    elements.root.children = ["audio"];
    if (count > 1) {
      elements.root.children = ["columns"];
      elements.columns = {
        type: "ColumnList",
        props: {},
        children: Array.from({ length: count }, (_, i) => {
          const key = `col${i}`;
          const last = i === count - 1;
          if (!last)
            elements[`text${i}`] = {
              type: "Paragraph",
              props: { text: `Example ${i}` },
            };
          elements[key] = {
            type: "Column",
            props: { widthRatio: 1 / count },
            children: [last ? "audio" : `text${i}`],
          };
          return key;
        }),
      };
    }
    const view = render(() => (
      <div class="home home-content">
        <AnkiReviewer blocks={sample} onRate={vi.fn()} />
      </div>
    ));
    const audio = view.container.querySelector("audio")!;
    const context = new AudioContext();
    try {
      audio.srcObject = context.createMediaStreamDestination().stream;
      const button = (name: string) => view.getByRole("button", { name });
      for (const name of [
        "Play",
        "Back 10 seconds",
        "Forward 10 seconds",
        "Mute",
      ]) {
        const control = button(name);
        expect(
          isCenterVisible(control),
          `${name}: ${JSON.stringify(control.getBoundingClientRect())}`,
        ).toBe(true);
      }
      await tap(button("Play"));
      await expect.poll(() => audio.paused).toBe(false);
      const mute = button("Mute");
      const before = mute.getBoundingClientRect();
      await tap(mute);
      expect(audio.muted).toBe(true);
      const volume = view.getByRole("slider", { name: "Volume" });
      volume.focus();
      for (const animation of volume.getAnimations()) animation.finish();
      expect(isCenterVisible(volume)).toBe(true);
      // Expanding the volume slider under a second tap can change the
      // level instead of restoring it.
      await tapAt(
        before.left + before.width / 2,
        before.top + before.height / 2,
      );
      expect(audio.muted).toBe(false);
      expect(audio.volume).toBe(1);
      expect(isCenterVisible(button("Pause"))).toBe(true);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
      if (count > 1 && width <= 390) {
        expect(audio.parentElement!.clientWidth).toBeGreaterThan(width * 0.8);
      }
    } finally {
      audio.pause();
      await context.close();
    }
  },
);

async function pixels(element: HTMLElement) {
  const png = await page.screenshot({ element, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  return new Uint32Array(
    context.getImageData(0, 0, image.width, image.height).data.buffer,
  );
}

test.each([375, 1024])(
  "keyboard focus paints a visible bookmark outline at %i px",
  async (width) => {
    await page.viewport(width, 700);
    const sample = blocks();
    sample.front.elements.line = {
      type: "Bookmark",
      props: { url: "https://example.test/notes", title: "Review notes" },
    };
    const view = render(() => (
      <AnkiReviewer blocks={sample} onRate={vi.fn()} />
    ));
    const front = view.getByRole("region", { name: "Front" });
    const link = view.getByRole("link");
    view.getByRole("button", { name: "Show answer" }).focus();
    const before = await pixels(front);
    await userEvent.tab({ shift: true });
    expect(link.matches(":focus-visible")).toBe(true);
    expect(contrast(link, link.parentElement!)).toBeGreaterThanOrEqual(3);
    // A computed outline can still be entirely clipped by the bookmark wrapper.
    const after = await pixels(front);
    const changed = after.filter((pixel, i) => pixel !== before[i]).length;
    expect(changed).toBeGreaterThan(2 * link.clientWidth);
  },
);

test.each(["light", "dark"])(
  "a bookmark destination remains readable in %s mode without a separate title",
  (scheme) => {
    const sample = blocks();
    const url = "https://example.test/notes";
    sample.front.elements.line = { type: "Bookmark", props: { url } };
    const view = render(() => (
      <div class="home" style={{ "color-scheme": scheme }}>
        <AnkiReviewer blocks={sample} onRate={vi.fn()} />
      </div>
    ));
    expect(contrast(view.getByText(url))).toBeGreaterThanOrEqual(4.5);
  },
);

const colors = [
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
];

test.each(["light", "dark"])(
  "Notion paragraph and inline colors have at least 4.5:1 contrast in %s mode",
  (scheme) => {
    const sample = blocks();
    const { elements } = sample.front;
    for (const name of colors) {
      const color = `var(--elmethis-color-notion-${name})`;
      const paragraph = `Paragraph ${name}`;
      const inline = `Inline ${name}`;
      elements.root.children!.push(name);
      elements[name] = {
        type: "Paragraph",
        props: { color },
        children: [paragraph],
      };
      elements[paragraph] = { type: "RichText", props: { text: paragraph } };
      elements.line.children!.push(inline);
      elements[inline] = { type: "RichText", props: { text: inline, color } };
    }
    const view = render(() => (
      <div class="home" style={{ "color-scheme": scheme }}>
        <AnkiReviewer blocks={sample} onRate={vi.fn()} />
      </div>
    ));
    const palette = new Set<string>();
    for (const name of colors) {
      const paragraph = view.getByText(`Paragraph ${name}`);
      const inline = view.getByText(`Inline ${name}`);
      const color = getComputedStyle(inline).color;
      expect(getComputedStyle(paragraph).color).toBe(color);
      palette.add(color);
      expect(contrast(paragraph), `Paragraph ${name}`).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(inline), `Inline ${name}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(palette.size).toBe(colors.length);
  },
);

test("paragraph and inline highlights retain the original Elmethis surfaces", () => {
  const sample = blocks();
  const yellow = "var(--elmethis-color-notion-yellow-surface)";
  const pink = "var(--elmethis-color-notion-pink-surface)";
  sample.front.elements.line.props.backgroundColor = yellow;
  sample.front.elements.word.props = {
    text: "Highlighted",
    backgroundColor: pink,
  };
  const view = render(() => <AnkiReviewer blocks={sample} onRate={vi.fn()} />);
  const run = view.getByText("Highlighted");
  for (const [element, surface] of [
    [run.closest("p")!, yellow],
    [run, pink],
  ] as const) {
    view.container.style.backgroundColor = surface;
    expect(getComputedStyle(element).backgroundColor).toBe(
      getComputedStyle(view.container).backgroundColor,
    );
  }
});

const canvas = document
  .createElement("canvas")
  .getContext("2d", { willReadFrequently: true })!;

export function contrast(
  element: Element,
  property: "color" | "outlineColor" | "borderBottomColor" = "color",
  background: Element = element,
) {
  const style = getComputedStyle(element);
  function luminance(color: string) {
    // Paint over the previous pixel to include translucent text colors.
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b] = Array.from(
      canvas.getImageData(0, 0, 1, 1).data,
      (byte) => {
        const value = byte / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      },
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  // Audio feedback paints a translucent surface over the card.
  const layers: string[] = [];
  let opacity = Number(style.opacity);
  for (let node = background.parentElement; node; node = node.parentElement) {
    const parent = getComputedStyle(node);
    // The bookmark URL is inside a transparent wrapper with group opacity.
    opacity *= Number(parent.opacity);
    layers.unshift(parent.backgroundColor);
  }
  canvas.globalAlpha = 1;
  canvas.clearRect(0, 0, 1, 1);
  for (const color of layers) {
    canvas.fillStyle = color;
    canvas.fillRect(0, 0, 1, 1);
  }
  const bg = luminance(getComputedStyle(background).backgroundColor);
  canvas.globalAlpha = opacity;
  const fg = luminance(style[property]);
  return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
}

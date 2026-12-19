const canvas = document
  .createElement("canvas")
  .getContext("2d", { willReadFrequently: true })!;

export function pixelContrast(a: Uint8ClampedArray, b: Uint8ClampedArray) {
  function luminance(pixel: Uint8ClampedArray) {
    const [r, g, b] = Array.from(pixel, (byte) => {
      const value = byte / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const bg = luminance(a);
  const fg = luminance(b);
  return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
}

export function contrast(
  element: Element,
  property:
    | "color"
    | "backgroundColor"
    | "outlineColor"
    | "borderBottomColor" = "color",
  background: Element = element,
  pseudo?: "::before" | "::marker",
) {
  const style = getComputedStyle(element, pseudo);
  // Audio feedback paints a translucent surface over the card.
  const layers = [getComputedStyle(background).backgroundColor];
  let opacity = Number(style.opacity);
  if (pseudo) opacity *= Number(getComputedStyle(element).opacity);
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
  const bg = canvas.getImageData(0, 0, 1, 1).data;
  canvas.globalAlpha = opacity;
  canvas.fillStyle = style[property];
  canvas.fillRect(0, 0, 1, 1);
  return pixelContrast(bg, canvas.getImageData(0, 0, 1, 1).data);
}

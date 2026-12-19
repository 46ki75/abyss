export function hasKeyboardFocus(element: Element | null): element is Element {
  return (
    element !== null &&
    element !== document.body &&
    element.matches(":focus-visible")
  );
}

/** Account for fixed overlays as well as scrolling outside the viewport. */
export function isCenterVisible(element: Element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return element.contains(
    document.elementFromPoint(left + width / 2, top + height / 2),
  );
}

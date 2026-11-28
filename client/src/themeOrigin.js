// The centre of the element that was pressed, in viewport coordinates.
// Theme changes are revealed outward from this point.
export function themeOrigin(element) {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

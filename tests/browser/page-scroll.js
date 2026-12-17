// Paste into a real browser console on every tab at 320, 390, 768 and 1280 CSS pixels, with
// Map settings and the header pickers open. jsdom does not perform layout, so this uses browser geometry.
(function checkPageScroll() {
  const root = document.scrollingElement;
  const failures = [];
  if (getComputedStyle(root).overflowY !== "hidden") failures.push("document can scroll");
  if (root.scrollHeight > root.clientHeight) failures.push(`content ${root.scrollHeight}px tall in a ${root.clientHeight}px viewport`);
  if (failures.length) throw new Error(`Page overflows: ${failures.join(", ")}`);
  return { viewport: root.clientHeight, fits: true };
})();

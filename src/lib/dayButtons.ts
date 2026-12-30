/**
 * Update `aria-pressed` on existing day buttons in place so keyboard focus
 * stays on the active button instead of being lost to a DOM rebuild.
 */
export function updatePressedInPlace(
  container: { querySelectorAll: (selector: string) => Iterable<Element> },
  selector: string,
  activeDateKey: string,
): boolean {
  const nodes = Array.from(container.querySelectorAll(selector));
  if (nodes.length === 0) return false;
  for (const node of nodes) {
    const key = node.getAttribute('data-date-key');
    if (key !== null) {
      node.setAttribute('aria-pressed', String(key === activeDateKey));
    }
  }
  return true;
}

/**
 * Capture the `data-date-key` of the currently focused button inside `container`
 * before rebuilding its children.
 */
export function getFocusedDateKey(
  container: { contains: (node: Node | null) => boolean },
  activeElement: Element | null,
): string | null {
  if (!activeElement || !container.contains(activeElement)) {
    return null;
  }
  return activeElement.getAttribute('data-date-key');
}

/**
 * Restore keyboard focus to the rebuilt button matching `dateKey`.
 */
export function restoreFocusedDateKey(
  container: { querySelectorAll: (selector: string) => Iterable<Element> },
  selector: string,
  dateKey: string | null,
): boolean {
  if (!dateKey) return false;
  for (const node of container.querySelectorAll(selector)) {
    if (node.getAttribute('data-date-key') === dateKey && 'focus' in node && typeof node.focus === 'function') {
      (node as HTMLElement).focus();
      return true;
    }
  }
  return false;
}

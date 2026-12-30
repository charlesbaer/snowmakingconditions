export interface VerticalRect {
  top: number;
  bottom: number;
}

export function isRectFullyInViewport(rect: VerticalRect, viewportHeight: number): boolean {
  return rect.top >= 0 && rect.bottom <= viewportHeight;
}

/**
 * Smoothly scroll an element into view when it is clipped or outside the viewport,
 * honoring reduced-motion preferences.
 */
export function scrollIntoViewIfNeeded(
  element: {
    getBoundingClientRect: () => VerticalRect;
    scrollIntoView: (options?: ScrollIntoViewOptions) => void;
  },
  viewportHeight: number,
  prefersReducedMotion: boolean,
): boolean {
  if (isRectFullyInViewport(element.getBoundingClientRect(), viewportHeight)) {
    return false;
  }
  element.scrollIntoView({
    behavior: prefersReducedMotion ? 'auto' : 'smooth',
    block: 'nearest',
  });
  return true;
}

import { describe, expect, it, vi } from 'vitest';
import { isRectFullyInViewport, scrollIntoViewIfNeeded } from '../viewport';

function mockElement(top: number, bottom: number) {
  const scrollIntoView = vi.fn();
  return {
    getBoundingClientRect: () => ({ top, bottom }),
    scrollIntoView,
  };
}

describe('viewport helpers', () => {
  it('detects whether a rect is fully inside the viewport vertically', () => {
    expect(isRectFullyInViewport({ top: 0, bottom: 200 }, 800)).toBe(true);
    expect(isRectFullyInViewport({ top: 100, bottom: 800 }, 800)).toBe(true);
    expect(isRectFullyInViewport({ top: -1, bottom: 200 }, 800)).toBe(false);
    expect(isRectFullyInViewport({ top: 600, bottom: 820 }, 800)).toBe(false);
  });

  it('does not scroll when verdict card is already fully visible', () => {
    const el = mockElement(120, 320);
    const didScroll = scrollIntoViewIfNeeded(el, 844, false);
    expect(didScroll).toBe(false);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
  });

  it('smoothly scrolls when verdict card is scrolled above the viewport', () => {
    const el = mockElement(-900, -680);
    const didScroll = scrollIntoViewIfNeeded(el, 844, false);
    expect(didScroll).toBe(true);
    expect(el.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'nearest',
    });
  });

  it('smoothly scrolls when verdict card is below the viewport', () => {
    const el = mockElement(760, 980);
    const didScroll = scrollIntoViewIfNeeded(el, 844, false);
    expect(didScroll).toBe(true);
    expect(el.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'nearest',
    });
  });

  it('uses instant scrolling when prefers-reduced-motion is enabled', () => {
    const el = mockElement(-400, -200);
    const didScroll = scrollIntoViewIfNeeded(el, 844, true);
    expect(didScroll).toBe(true);
    expect(el.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'nearest',
    });
  });
});

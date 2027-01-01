import { describe, expect, it, vi } from 'vitest';
import { expandAnchorTarget, setupAnchorNavigation } from '../anchorNav';

function makeElement(options: {
  tagName?: string;
  open?: boolean;
  parent?: any;
  hasAttribute?: (name: string) => boolean;
  setAttribute?: (name: string, val: string) => void;
  scrollIntoView?: ReturnType<typeof vi.fn>;
  focus?: ReturnType<typeof vi.fn>;
}) {
  const el: any = {
    tagName: options.tagName ?? 'div',
    open: options.open,
    scrollIntoView: options.scrollIntoView ?? vi.fn(),
    focus: options.focus ?? vi.fn(),
    hasAttribute: options.hasAttribute ?? vi.fn(() => false),
    setAttribute: options.setAttribute ?? vi.fn(),
    closest: vi.fn((sel: string) => {
      if (sel === 'details' && options.parent) {
        return options.parent;
      }
      return null;
    }),
  };
  return el;
}

describe('anchorNav', () => {
  it('expands collapsed <details> when targeting an element inside it', () => {
    const details = makeElement({ tagName: 'details', open: false });
    const heading = makeElement({ tagName: 'h2', parent: details });

    const root = {
      querySelector: (sel: string) => (sel === '#methodology-heading' ? heading : null),
    };

    const result = expandAnchorTarget('#methodology-heading', root);
    expect(result).toBe(heading);
    expect(details.open).toBe(true);
  });

  it('expands <details> when targeting the <details> element directly', () => {
    const details = makeElement({ tagName: 'details', open: false });

    const root = {
      querySelector: (sel: string) => (sel === '#my-details' ? details : null),
    };

    const result = expandAnchorTarget('#my-details', root);
    expect(result).toBe(details);
    expect(details.open).toBe(true);
  });

  it('safely handles non-existent or invalid hashes', () => {
    const root = {
      querySelector: () => null,
    };
    expect(expandAnchorTarget('', root)).toBeNull();
    expect(expandAnchorTarget('#', root)).toBeNull();
    expect(expandAnchorTarget('#non-existent-element-xyz', root)).toBeNull();
  });

  it('handles click events on in-page anchor links and expands target details', () => {
    const details = makeElement({ tagName: 'details', open: false });
    const target = makeElement({ tagName: 'h2', parent: details });

    const listeners: Record<string, ((ev: any) => void)[]> = {};
    const doc = {
      querySelector: (sel: string) => (sel === '#target-section' ? target : null),
      addEventListener: (type: string, fn: any) => {
        listeners[type] = listeners[type] ?? [];
        listeners[type].push(fn);
      },
      removeEventListener: (type: string, fn: any) => {
        listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
      },
    };

    const winListeners: Record<string, ((ev: any) => void)[]> = {};
    const win = {
      location: { hash: '' },
      history: { pushState: vi.fn() },
      matchMedia: vi.fn(() => ({ matches: false })),
      addEventListener: (type: string, fn: any) => {
        winListeners[type] = winListeners[type] ?? [];
        winListeners[type].push(fn);
      },
      removeEventListener: (type: string, fn: any) => {
        winListeners[type] = (winListeners[type] ?? []).filter((f) => f !== fn);
      },
    };

    const cleanup = setupAnchorNavigation(doc, win);

    const mockLink = {
      getAttribute: (k: string) => (k === 'href' ? '#target-section' : null),
    };

    const event = {
      target: {
        closest: (sel: string) => (sel === 'a[href^="#"]' ? mockLink : null),
      },
      preventDefault: vi.fn(),
    };

    // Trigger click listener
    listeners['click'][0](event);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(details.open).toBe(true);
    expect(win.history.pushState).toHaveBeenCalledWith(null, '', '#target-section');
    expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });
    expect(target.setAttribute).toHaveBeenCalledWith('tabindex', '-1');
    expect(target.focus).toHaveBeenCalledWith({ preventScroll: true });

    cleanup();
    expect(listeners['click'].length).toBe(0);
    expect(winListeners['hashchange'].length).toBe(0);
  });
});

/**
 * In-page anchor navigation helper.
 * Automatically expands any collapsed <details> elements containing the target anchor,
 * respects prefers-reduced-motion, and focuses the target element for accessibility.
 */

export interface QueryableRoot {
  querySelector: (selectors: string) => Element | null;
}

export function expandAnchorTarget(
  hash: string,
  root: QueryableRoot = document,
): HTMLElement | Element | null {
  if (!hash || hash.length <= 1) return null;
  try {
    const target = root.querySelector(hash);
    if (!target) return null;
    const details =
      (target as { tagName?: string }).tagName?.toLowerCase() === 'details'
        ? (target as HTMLDetailsElement)
        : (target.closest?.('details') as HTMLDetailsElement | null);
    if (details && !details.open) {
      details.open = true;
    }
    return target;
  } catch {
    return null;
  }
}

export interface NavEventTarget {
  addEventListener: (type: string, listener: (ev: any) => void) => void;
  removeEventListener: (type: string, listener: (ev: any) => void) => void;
}

export function setupAnchorNavigation(
  doc: NavEventTarget & QueryableRoot = document,
  win: NavEventTarget & {
    location: { hash: string };
    history?: { pushState: (data: any, unused: string, url?: string | URL | null) => void };
    matchMedia?: (query: string) => { matches: boolean };
  } = window,
): () => void {
  const handleClick = (event: { target: unknown; preventDefault?: () => void }) => {
    const target = event.target as { closest?: (s: string) => Element | null } | null;
    const link = target?.closest?.('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute('href');
    if (!hash || hash.length <= 1) return;
    const targetEl = expandAnchorTarget(hash, doc);
    if (targetEl) {
      event.preventDefault?.();
      try {
        win.history?.pushState(null, '', hash);
      } catch {
        // history API might fail in some test environments
      }
      const prefersReducedMotion =
        typeof win.matchMedia === 'function' &&
        win.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (typeof (targetEl as HTMLElement).scrollIntoView === 'function') {
        (targetEl as HTMLElement).scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      }
      if (typeof targetEl.hasAttribute === 'function' && !targetEl.hasAttribute('tabindex')) {
        targetEl.setAttribute('tabindex', '-1');
      }
      if (typeof (targetEl as HTMLElement).focus === 'function') {
        (targetEl as HTMLElement).focus({ preventScroll: true });
      }
    }
  };

  const handleHashChange = () => {
    expandAnchorTarget(win.location.hash, doc);
  };

  doc.addEventListener('click', handleClick);
  win.addEventListener('hashchange', handleHashChange);

  if (win.location.hash) {
    expandAnchorTarget(win.location.hash, doc);
  }

  return () => {
    doc.removeEventListener('click', handleClick);
    win.removeEventListener('hashchange', handleHashChange);
  };
}

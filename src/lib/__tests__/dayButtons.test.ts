import { describe, expect, it, vi } from 'vitest';
import {
  getFocusedDateKey,
  restoreFocusedDateKey,
  updatePressedInPlace,
} from '../dayButtons';

function makeButton(dateKey: string, pressed: boolean) {
  const attrs: Record<string, string> = {
    'data-date-key': dateKey,
    'aria-pressed': String(pressed),
  };
  return {
    getAttribute: (k: string) => attrs[k] ?? null,
    setAttribute: (k: string, v: string) => {
      attrs[k] = v;
    },
    focus: vi.fn(),
  };
}

describe('dayButtons focus preservation', () => {
  it('updates aria-pressed on existing button instances without replacing nodes', () => {
    const b1 = makeButton('2026-12-30', true);
    const b2 = makeButton('2026-12-31', false);
    const container = {
      querySelectorAll: () => [b1, b2] as unknown as Element[],
    };

    const updated = updatePressedInPlace(container, '.daily-row', '2026-12-31');
    expect(updated).toBe(true);
    expect(b1.getAttribute('aria-pressed')).toBe('false');
    expect(b2.getAttribute('aria-pressed')).toBe('true');
  });

  it('returns false when no existing buttons are present', () => {
    const container = { querySelectorAll: () => [] as Element[] };
    expect(updatePressedInPlace(container, '.daily-row', '2026-12-30')).toBe(false);
  });

  it('captures and restores focus by data-date-key across full rebuilds', () => {
    const oldB2 = makeButton('2026-12-31', true);
    const oldContainer = {
      contains: (node: Node | null) => node === (oldB2 as unknown as Node),
    };
    const key = getFocusedDateKey(oldContainer, oldB2 as unknown as Element);
    expect(key).toBe('2026-12-31');

    const newB1 = makeButton('2026-12-30', false);
    const newB2 = makeButton('2026-12-31', true);
    const newContainer = {
      querySelectorAll: () => [newB1, newB2] as unknown as Element[],
    };

    expect(restoreFocusedDateKey(newContainer, '.daily-row', key)).toBe(true);
    expect(newB1.focus).not.toHaveBeenCalled();
    expect(newB2.focus).toHaveBeenCalledTimes(1);
  });
});

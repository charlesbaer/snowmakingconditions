import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifySnowmaking, fToC } from '../../lib/psychrometrics';
import { SnowmakingChart, type ChartState } from '../SnowmakingChart';

class FakeElement {
  public tagName: string;
  public children: FakeElement[] = [];
  public attributes: Record<string, string> = {};
  public textContent = '';
  public listeners: Record<string, Array<(event: unknown) => void>> = {};

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(k: string, v: string | number): void {
    this.attributes[k] = String(v);
  }

  getAttribute(k: string): string | undefined {
    return this.attributes[k];
  }

  appendChild(c: FakeElement): FakeElement {
    this.children.push(c);
    return c;
  }

  replaceChildren(...kids: FakeElement[]): void {
    this.children = [...kids];
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    this.listeners[type] ??= [];
    this.listeners[type].push(fn);
  }

  dispatch(type: string, event: unknown = {}): void {
    for (const fn of this.listeners[type] ?? []) {
      fn(event);
    }
  }

  getBoundingClientRect(): { width: number; height: number; left: number; top: number } {
    return { width: 880, height: 540, left: 0, top: 0 };
  }

  querySelectorAll(selector: string): FakeElement[] {
    const res: FakeElement[] = [];
    const walk = (node: FakeElement): void => {
      if (selector.startsWith('.')) {
        const targetClass = selector.slice(1);
        const classes = (node.attributes.class || '').split(/\s+/);
        if (classes.includes(targetClass)) {
          res.push(node);
        }
      } else if (node.tagName === selector) {
        res.push(node);
      }
      for (const ch of node.children) {
        walk(ch);
      }
    };
    walk(this);
    return res;
  }
}

describe('SnowmakingChart', () => {
  beforeEach(() => {
    (globalThis as unknown as { document: unknown }).document = {
      createElementNS(_ns: string, tag: string) {
        return new FakeElement(tag);
      },
      createElement(tag: string) {
        return new FakeElement(tag);
      },
    };
  });

  it('renders forecast dots and labels without the dotted forecast line path', () => {
    const container = new FakeElement('div') as unknown as HTMLElement;
    const initialState: ChartState = {
      units: 'imperial',
      elevationMeters: 500,
      resortLabel: 'Seven Springs',
      current: { tempC: -5, rh: 70 },
      hourly: [
        {
          time: '2026-12-30T00:00',
          dateKey: '2026-12-30',
          offsetHours: 0,
          tempC: -5,
          rh: 70,
          wetBulbC: -7,
          windKmh: 10,
          weatherCode: 1,
          weatherLabel: 'Clear',
          assessment: classifySnowmaking(-7),
        },
        {
          time: '2026-12-30T12:00',
          dateKey: '2026-12-30',
          offsetHours: 12,
          tempC: -4,
          rh: 65,
          wetBulbC: -6,
          windKmh: 10,
          weatherCode: 1,
          weatherLabel: 'Clear',
          assessment: classifySnowmaking(-6),
        },
        {
          time: '2026-12-30T24:00',
          dateKey: '2026-12-31',
          offsetHours: 24,
          tempC: -3,
          rh: 60,
          wetBulbC: -5,
          windKmh: 10,
          weatherCode: 1,
          weatherLabel: 'Clear',
          assessment: classifySnowmaking(-5),
        },
      ],
      showForecast: true,
      activeOffsetHours: 0,
      pinned: null,
      hover: null,
    };

    new SnowmakingChart(container, initialState);

    const fakeContainer = container as unknown as FakeElement;
    const forecastPaths = fakeContainer.querySelectorAll('.chart-forecast-path');
    const forecastDots = fakeContainer.querySelectorAll('.chart-forecast-dot');
    const forecastLabels = fakeContainer.querySelectorAll('.chart-forecast-label');

    // Forecast line path must be removed
    expect(forecastPaths).toHaveLength(0);
    // Forecast key offset dots (+12h, +24h) and labels must remain
    expect(forecastDots.length).toBeGreaterThan(0);
    expect(forecastLabels.length).toBeGreaterThan(0);
  });

  it('supports keyboard focus, arrow stepping, Enter pinning, and Escape clearing', () => {
    const container = new FakeElement('div');
    const onHover = vi.fn();
    const onPin = vi.fn();
    const onClearPin = vi.fn();

    new SnowmakingChart(
      container as unknown as HTMLElement,
      {
        units: 'imperial',
        elevationMeters: 500,
        resortLabel: 'Seven Springs',
        current: { tempC: fToC(25), rh: 50 },
        hourly: [],
        showForecast: false,
        activeOffsetHours: 0,
        pinned: null,
        hover: null,
      },
      { onHover, onPin, onClearPin },
    );

    const hitRect = container.querySelectorAll('.chart-hit-target')[0];
    expect(hitRect.getAttribute('tabindex')).toBe('0');
    expect(hitRect.getAttribute('role')).toBe('group');

    hitRect.dispatch('focus');
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ rh: 50 }),
    );

    const preventDefault = vi.fn();
    hitRect.dispatch('keydown', { key: 'ArrowRight', shiftKey: false, preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    const afterRight = onHover.mock.calls.at(-1)?.[0];
    expect(afterRight.tempC).toBeCloseTo(fToC(26), 3);

    hitRect.dispatch('keydown', { key: 'ArrowUp', shiftKey: true, preventDefault });
    const afterUp = onHover.mock.calls.at(-1)?.[0];
    expect(afterUp.rh).toBe(60);

    hitRect.dispatch('keydown', { key: 'Enter', preventDefault });
    expect(onPin).toHaveBeenCalledWith(expect.objectContaining({ rh: 60 }));

    hitRect.dispatch('keydown', { key: 'Escape', preventDefault });
    expect(onClearPin).toHaveBeenCalledTimes(1);
    expect(onHover).toHaveBeenLastCalledWith(null);
  });

  it('places clustered forecast labels without overlapping other labels or dots', () => {
    const container = new FakeElement('div') as unknown as HTMLElement;
    const hourly = [];
    // Dense cluster of 73 hours oscillating around 20°F (-6.7°C) and 60% RH
    for (let i = 0; i <= 72; i++) {
      const tempC = -6.7 + (i % 5) * 0.35;
      const rh = 55 + (i % 4) * 3;
      const wetBulbC = tempC - 1;
      const day = String(30 + Math.floor(i / 24)).padStart(2, '0');
      const hh = String(i % 24).padStart(2, '0');
      hourly.push({
        time: `2026-12-${day}T${hh}:00`,
        dateKey: `2026-12-${day}`,
        offsetHours: i,
        tempC,
        rh,
        wetBulbC,
        windKmh: 10,
        weatherCode: 1,
        weatherLabel: 'Clear',
        assessment: classifySnowmaking(wetBulbC),
      });
    }

    new SnowmakingChart(container, {
      units: 'imperial',
      elevationMeters: 500,
      resortLabel: 'Seven Springs',
      current: { tempC: hourly[0].tempC, rh: hourly[0].rh },
      hourly,
      showForecast: true,
      activeOffsetHours: 0,
      pinned: null,
      hover: null,
    });

    const fake = container as unknown as FakeElement;
    const labels = fake.querySelectorAll('.chart-forecast-label').map((el) => {
      const x = Number(el.getAttribute('x'));
      const y = Number(el.getAttribute('y'));
      return { left: x - 17, top: y - 11, right: x + 17, bottom: y + 3, text: el.textContent };
    });
    const dots = [
      ...fake.querySelectorAll('.chart-forecast-dot').map((el) => ({
        x: Number(el.getAttribute('cx')),
        y: Number(el.getAttribute('cy')),
        r: 3.6,
      })),
      ...fake.querySelectorAll('.chart-forecast-dot-minor').map((el) => ({
        x: Number(el.getAttribute('cx')),
        y: Number(el.getAttribute('cy')),
        r: 1.7,
      })),
    ];

    // No two placed labels may overlap
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        const overlaps = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        expect(overlaps, `Labels ${a.text} and ${b.text} overlapped`).toBe(false);
      }
      // No placed label may overlap any forecast dot
      const a = labels[i];
      for (const dot of dots) {
        const closestX = Math.max(a.left, Math.min(dot.x, a.right));
        const closestY = Math.max(a.top, Math.min(dot.y, a.bottom));
        const dist = Math.hypot(dot.x - closestX, dot.y - closestY);
        expect(dist, `Label ${a.text} overlapped dot`).toBeGreaterThanOrEqual(dot.r);
      }
    }
  });
});

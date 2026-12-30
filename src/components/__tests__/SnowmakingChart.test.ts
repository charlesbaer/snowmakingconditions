import { beforeEach, describe, expect, it } from 'vitest';
import { classifySnowmaking } from '../../lib/psychrometrics';
import { SnowmakingChart, type ChartState } from '../SnowmakingChart';

class FakeElement {
  public tagName: string;
  public children: FakeElement[] = [];
  public attributes: Record<string, string> = {};
  public textContent = '';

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

  addEventListener(): void {}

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
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifySnowmaking, fToC } from '../../lib/psychrometrics';
import type { WeatherHourlyPoint } from '../../lib/weather';
import { WetBulbLineChart, type WetBulbLineChartState } from '../WetBulbLineChart';

class FakeSvgElement {
  public tagName: string;
  public className = '';
  public attributes: Record<string, string> = {};
  public children: FakeSvgElement[] = [];
  public textContent = '';
  public listeners: Record<string, Array<(event: unknown) => void>> = {};

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(k: string, v: string | number): void {
    this.attributes[k] = String(v);
    if (k === 'class') {
      this.className = String(v);
    }
  }

  getAttribute(k: string): string | undefined {
    return this.attributes[k];
  }

  appendChild(child: FakeSvgElement): FakeSvgElement {
    this.children.push(child);
    return child;
  }

  replaceChildren(...kids: FakeSvgElement[]): void {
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
    return { width: 880, height: 440, left: 0, top: 0 };
  }

  querySelectorAll(selector: string): FakeSvgElement[] {
    const out: FakeSvgElement[] = [];
    const walk = (node: FakeSvgElement): void => {
      if (selector.startsWith('.')) {
        const cls = selector.slice(1);
        if (node.className.split(/\s+/).includes(cls)) {
          out.push(node);
        }
      } else if (node.tagName === selector) {
        out.push(node);
      }
      for (const ch of node.children) walk(ch);
    };
    walk(this);
    return out;
  }
}

function makePoint(hour: number, offset: number, wbF: number): WeatherHourlyPoint {
  const wbC = fToC(wbF);
  return {
    time: `2027-01-01T${String(hour).padStart(2, '0')}:00`,
    dateKey: '2027-01-01',
    offsetHours: offset,
    tempC: wbC + 2,
    rh: 65,
    wetBulbC: wbC,
    windKmh: 12,
    weatherCode: 1,
    weatherLabel: 'Clear',
    assessment: classifySnowmaking(wbC),
  };
}

describe('WetBulbLineChart', () => {
  beforeEach(() => {
    (globalThis as unknown as { document: unknown }).document = {
      createElementNS(_ns: string, tag: string) {
        return new FakeSvgElement(tag);
      },
      createElement(tag: string) {
        return new FakeSvgElement(tag);
      },
    };
  });

  it('renders line chart with 4 category overlay zones and wet-bulb line path', () => {
    const container = new FakeSvgElement('div');
    const hourly: WeatherHourlyPoint[] = [
      makePoint(0, 0, 18),   // Optimal
      makePoint(6, 6, 22),   // Good
      makePoint(12, 12, 26), // Marginal
      makePoint(18, 18, 30), // Too warm
      makePoint(24, 24, 15), // Optimal milestone
    ];

    const initialState: WetBulbLineChartState = {
      units: 'imperial',
      elevationMeters: 600,
      resortLabel: 'Seven Springs',
      hourly,
      activeOffsetHours: 6,
      hoverOffsetHours: null,
    };

    new WetBulbLineChart(container as unknown as HTMLElement, initialState);

    // Verify 4 category background overlay bands are present
    const optZones = container.querySelectorAll('.zone-optimal');
    const goodZones = container.querySelectorAll('.zone-good');
    const margZones = container.querySelectorAll('.zone-marginal');
    const warmZones = container.querySelectorAll('.zone-too-warm');

    expect(optZones.length).toBeGreaterThanOrEqual(1);
    expect(goodZones.length).toBeGreaterThanOrEqual(1);
    expect(margZones.length).toBeGreaterThanOrEqual(1);
    expect(warmZones.length).toBeGreaterThanOrEqual(1);

    // Verify wet-bulb line path is drawn
    const linePath = container.querySelectorAll('.chart-line-wb');
    expect(linePath).toHaveLength(1);
    expect(linePath[0].getAttribute('d')).toContain('M');

    // Verify milestone dots and labels (+12h, +24h)
    const milestoneDots = container.querySelectorAll('.chart-forecast-dot');
    const milestoneLabels = container.querySelectorAll('.chart-forecast-label');
    expect(milestoneDots.length).toBeGreaterThanOrEqual(2);
    expect(milestoneLabels.length).toBeGreaterThanOrEqual(2);

    // Active marker at offset 6 (Good)
    const activeHalo = container.querySelectorAll('.chart-marker-halo');
    expect(activeHalo.length).toBeGreaterThanOrEqual(1);
    expect(activeHalo[0].className).toContain('zone-good');
  });

  it('supports keyboard navigation via left and right arrow keys and select callback', () => {
    const container = new FakeSvgElement('div');
    const onSelectOffset = vi.fn();
    const onHover = vi.fn();

    const hourly: WeatherHourlyPoint[] = [
      makePoint(0, 0, 18),
      makePoint(1, 1, 19),
      makePoint(2, 2, 20),
      makePoint(3, 3, 21),
    ];

    new WetBulbLineChart(
      container as unknown as HTMLElement,
      {
        units: 'imperial',
        elevationMeters: 500,
        resortLabel: 'Seven Springs',
        hourly,
        activeOffsetHours: 1,
        hoverOffsetHours: null,
      },
      { onSelectOffset, onHover },
    );

    const hitRect = container.querySelectorAll('.chart-hit-target')[0];
    expect(hitRect.getAttribute('tabindex')).toBe('0');
    expect(hitRect.getAttribute('role')).toBe('group');

    // ArrowRight steps forward
    const preventDefault = vi.fn();
    hitRect.dispatch('keydown', { key: 'ArrowRight', preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    expect(onSelectOffset).toHaveBeenCalledWith(2);

    // ArrowLeft steps backward
    hitRect.dispatch('keydown', { key: 'ArrowLeft', preventDefault });
    expect(onSelectOffset).toHaveBeenCalledWith(0);
  });

  it('displays empty state when hourly forecast is empty', () => {
    const container = new FakeSvgElement('div');
    new WetBulbLineChart(container as unknown as HTMLElement, {
      units: 'imperial',
      elevationMeters: 500,
      resortLabel: null,
      hourly: [],
      activeOffsetHours: 0,
      hoverOffsetHours: null,
    });

    const empty = container.querySelectorAll('.chart-empty-state');
    expect(empty).toHaveLength(1);
    expect(empty[0].textContent).toContain('unavailable');
  });
});

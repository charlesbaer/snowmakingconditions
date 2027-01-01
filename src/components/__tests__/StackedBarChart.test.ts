import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifySnowmaking, fToC } from '../../lib/psychrometrics';
import { type WeatherHourlyPoint, buildDailyForecasts } from '../../lib/weather';
import { StackedBarChart, formatDayLabel } from '../StackedBarChart';

class FakeSvgElement {
  public tagName: string;
  public className = '';
  public attributes: Record<string, string> = {};
  public children: FakeSvgElement[] = [];

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(k: string, v: string): void {
    this.attributes[k] = v;
  }

  getAttribute(k: string): string | undefined {
    return this.attributes[k];
  }

  appendChild(child: FakeSvgElement): FakeSvgElement {
    this.children.push(child);
    return child;
  }

  querySelectorAll(className: string): FakeSvgElement[] {
    const out: FakeSvgElement[] = [];
    const walk = (node: FakeSvgElement): void => {
      if (node.className.split(/\s+/).includes(className)) {
        out.push(node);
      }
      for (const ch of node.children) walk(ch);
    };
    walk(this);
    return out;
  }
}

class FakeHtmlElement {
  public tagName: string;
  public className = '';
  public type = '';
  public hidden = false;
  public textContent = '';
  public attributes: Record<string, string> = {};
  public children: Array<FakeHtmlElement | FakeSvgElement> = [];
  public listeners: Record<string, Array<() => void>> = {};
  public classList = {
    add: (c: string) => {
      const parts = new Set(this.className.split(/\s+/).filter(Boolean));
      parts.add(c);
      this.className = Array.from(parts).join(' ');
    },
    remove: (c: string) => {
      const parts = new Set(this.className.split(/\s+/).filter(Boolean));
      parts.delete(c);
      this.className = Array.from(parts).join(' ');
    },
    contains: (c: string) => this.className.split(/\s+/).includes(c),
  };

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(k: string, v: string): void {
    this.attributes[k] = v;
  }

  getAttribute(k: string): string | undefined {
    return this.attributes[k];
  }

  appendChild(child: FakeHtmlElement | FakeSvgElement): FakeHtmlElement | FakeSvgElement {
    this.children.push(child);
    return child;
  }

  replaceChildren(...kids: Array<FakeHtmlElement | FakeSvgElement>): void {
    this.children = [...kids];
  }

  addEventListener(event: string, fn: () => void): void {
    this.listeners[event] ??= [];
    this.listeners[event].push(fn);
  }

  click(): void {
    for (const fn of this.listeners.click ?? []) {
      fn();
    }
  }

  querySelectorAll(className: string): FakeHtmlElement[] {
    const out: FakeHtmlElement[] = [];
    const walk = (node: FakeHtmlElement | FakeSvgElement): void => {
      if ('classList' in node && node.className.split(/\s+/).includes(className)) {
        out.push(node as FakeHtmlElement);
      }
      for (const ch of node.children) walk(ch);
    };
    walk(this);
    return out;
  }
}

function makePoint(dateKey: string, hour: number, offset: number, wbF: number): WeatherHourlyPoint {
  const wbC = fToC(wbF);
  return {
    time: `${dateKey}T${String(hour).padStart(2, '0')}:00`,
    dateKey,
    offsetHours: offset,
    tempC: wbC + 2,
    rh: 60,
    wetBulbC: wbC,
    windKmh: 10,
    weatherCode: 1,
    weatherLabel: 'Clear',
    assessment: classifySnowmaking(wbC),
  };
}

describe('StackedBarChart', () => {
  beforeEach(() => {
    (globalThis as unknown as { document: unknown }).document = {
      createElement(tag: string) {
        return new FakeHtmlElement(tag);
      },
      createElementNS(_ns: string, tag: string) {
        return new FakeSvgElement(tag);
      },
    };
  });

  it('formats day labels correctly for today and future days', () => {
    expect(formatDayLabel('2027-01-01', true).title).toBe('Today');
    expect(formatDayLabel('2027-01-01', true).subtitle).toBe('Jan 1');
    const future = formatDayLabel('2027-01-02', false);
    expect(future.title).toBe('Sat');
    expect(future.subtitle).toBe('Jan 2');
  });

  it('renders stacked bars for each day with accurate category segments and aria labels', () => {
    const hourly: WeatherHourlyPoint[] = [];
    // Day 1: Today, 6 hours: 2 optimal, 2 good, 1 marginal, 1 too-warm
    hourly.push(makePoint('2027-01-01', 18, 0, 18));
    hourly.push(makePoint('2027-01-01', 19, 1, 19));
    hourly.push(makePoint('2027-01-01', 20, 2, 23));
    hourly.push(makePoint('2027-01-01', 21, 3, 24));
    hourly.push(makePoint('2027-01-01', 22, 4, 27));
    hourly.push(makePoint('2027-01-01', 23, 5, 32));

    // Day 2: 24 hours: all optimal
    for (let h = 0; h < 24; h++) {
      hourly.push(makePoint('2027-01-02', h, 6 + h, 18));
    }

    const days = buildDailyForecasts(hourly, 2);
    expect(days).toHaveLength(2);
    expect(days[0].optimalHours).toBe(2);
    expect(days[0].goodHours).toBe(2);
    expect(days[0].marginalHours).toBe(1);
    expect(days[0].tooWarmHours).toBe(1);
    expect(days[0].viableHours).toBe(5);

    expect(days[1].optimalHours).toBe(24);
    expect(days[1].goodHours).toBe(0);
    expect(days[1].marginalHours).toBe(0);
    expect(days[1].tooWarmHours).toBe(0);

    const mount = new FakeHtmlElement('div');
    const onSelectDay = vi.fn();
    const chart = new StackedBarChart(mount as unknown as HTMLElement, { onSelectDay });

    chart.update(days, '2027-01-01');
    expect(mount.hidden).toBe(false);

    const dayBtns = mount.querySelectorAll('stacked-bar-day-btn');
    expect(dayBtns).toHaveLength(2);

    // Active state
    expect(dayBtns[0].getAttribute('aria-pressed')).toBe('true');
    expect(dayBtns[0].classList.contains('is-active')).toBe(true);
    expect(dayBtns[1].getAttribute('aria-pressed')).toBe('false');

    // Accessible description contains hour breakdown
    expect(dayBtns[0].getAttribute('aria-label')).toContain('2h optimal');
    expect(dayBtns[0].getAttribute('aria-label')).toContain('2h good');
    expect(dayBtns[0].getAttribute('aria-label')).toContain('1h marginal');
    expect(dayBtns[0].getAttribute('aria-label')).toContain('1h too warm');

    // Clicking day button calls onSelectDay
    dayBtns[1].click();
    expect(onSelectDay).toHaveBeenCalledWith(days[1]);

    // Footer viable hours label does not include 'snow' to avoid confusion with natural snowfall
    const viablePills = mount.querySelectorAll('bar-day-viable');
    expect(viablePills).toHaveLength(2);
    expect(viablePills[0].textContent).toBe('5h');
    expect(viablePills[1].textContent).toBe('24h');
    expect(viablePills[0].textContent).not.toContain('snow');
    expect(viablePills[1].textContent).not.toContain('snow');

    // syncActive updates pressed state
    chart.syncActive('2027-01-02');
    expect(dayBtns[0].getAttribute('aria-pressed')).toBe('false');
    expect(dayBtns[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('formats 0 viable hours without snow suffix', () => {
    const hourly = [makePoint('2027-01-01', 0, 0, 35)]; // 35F wet-bulb is too-warm
    const days = buildDailyForecasts(hourly, 1);
    const mount = new FakeHtmlElement('div');
    const chart = new StackedBarChart(mount as unknown as HTMLElement);
    chart.update(days, '2027-01-01');

    const viablePills = mount.querySelectorAll('bar-day-viable');
    expect(viablePills).toHaveLength(1);
    expect(viablePills[0].textContent).toBe('0h');
    expect(viablePills[0].textContent).not.toContain('snow');
  });

  it('hides container when daily list is empty', () => {
    const mount = new FakeHtmlElement('div');
    const chart = new StackedBarChart(mount as unknown as HTMLElement);
    chart.update([], '');
    expect(mount.hidden).toBe(true);
  });
});

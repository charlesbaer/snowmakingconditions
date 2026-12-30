import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifySnowmaking, fToC } from '../../lib/psychrometrics';
import type { WeatherHourlyPoint } from '../../lib/weather';
import { HourlyTimeline, formatCompactHour, groupHourlyIntoDays } from '../HourlyTimeline';

class FakeHtmlElement {
  public tagName: string;
  public className = '';
  public type = '';
  public hidden = false;
  public textContent = '';
  public attributes: Record<string, string> = {};
  public children: FakeHtmlElement[] = [];
  public listeners: Record<string, Array<() => void>> = {};

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  setAttribute(k: string, v: string): void {
    this.attributes[k] = v;
  }

  getAttribute(k: string): string | undefined {
    return this.attributes[k];
  }

  appendChild(child: FakeHtmlElement): FakeHtmlElement {
    this.children.push(child);
    return child;
  }

  replaceChildren(...kids: FakeHtmlElement[]): void {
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
    const walk = (node: FakeHtmlElement): void => {
      if (node.className.split(/\s+/).includes(className)) {
        out.push(node);
      }
      for (const ch of node.children) walk(ch);
    };
    walk(this);
    return out;
  }
}

function makeHourlySequence(startDate: string, startHour: number, count: number): WeatherHourlyPoint[] {
  const pts: WeatherHourlyPoint[] = [];
  const base = new Date(`${startDate}T${String(startHour).padStart(2, '0')}:00:00Z`);
  for (let i = 0; i < count; i++) {
    const d = new Date(base.getTime() + i * 3600 * 1000);
    const dateKey = d.toISOString().slice(0, 10);
    const hour = String(d.getUTCHours()).padStart(2, '0');
    const wbF = i % 4 === 0 ? 18 : i % 4 === 1 ? 23 : i % 4 === 2 ? 27 : 34;
    const wbC = fToC(wbF);
    pts.push({
      time: `${dateKey}T${hour}:00`,
      dateKey,
      offsetHours: i,
      tempC: wbC + 1,
      rh: 70,
      wetBulbC: wbC,
      windKmh: 10,
      weatherCode: 1,
      weatherLabel: 'Clear',
      assessment: classifySnowmaking(wbC),
    });
  }
  return pts;
}

describe('HourlyTimeline', () => {
  beforeEach(() => {
    (globalThis as unknown as { document: unknown }).document = {
      createElement(tag: string) {
        return new FakeHtmlElement(tag);
      },
    };
  });

  it('groups hourly data by calendar day boundaries up to maxHours', () => {
    const hourly = makeHourlySequence('2026-12-29', 20, 80);
    const groups = groupHourlyIntoDays(hourly, 72);
    expect(groups).toHaveLength(4);
    expect(groups[0].isToday).toBe(true);
    expect(groups[0].points).toHaveLength(4); // 20,21,22,23
    expect(groups[1].dateKey).toBe('2026-12-30');
    expect(groups[1].points).toHaveLength(24);
    expect(groups[2].dateKey).toBe('2026-12-31');
    expect(groups[2].points).toHaveLength(24);
    expect(groups[3].dateKey).toBe('2027-01-01');
    expect(groups[3].points).toHaveLength(20);
  });

  it('formats compact hour labels cleanly', () => {
    expect(formatCompactHour('2026-12-29T20:00', true)).toBe('Now');
    expect(formatCompactHour('2026-12-30T00:00', false)).toBe('12a');
    expect(formatCompactHour('2026-12-30T06:00', false)).toBe('6a');
    expect(formatCompactHour('2026-12-30T12:00', false)).toBe('12p');
    expect(formatCompactHour('2026-12-30T18:00', false)).toBe('6p');
    expect(formatCompactHour('2026-12-30T03:00', false)).toBe('');
  });

  it('renders zone symbols (not color alone), accessible labels, day groups, and selection callback', () => {
    const mount = new FakeHtmlElement('div');
    const onSelectOffset = vi.fn();
    const timeline = new HourlyTimeline(mount as unknown as HTMLElement, { onSelectOffset });
    const hourly = makeHourlySequence('2026-12-29', 22, 10);

    timeline.update(hourly, 0, 'imperial');
    expect(mount.hidden).toBe(false);

    const dayGroups = mount.querySelectorAll('hourly-day-group');
    expect(dayGroups).toHaveLength(2);

    const cells = mount.querySelectorAll('hourly-cell');
    expect(cells).toHaveLength(10);
    expect(cells[0].getAttribute('aria-pressed')).toBe('true');
    expect(cells[1].getAttribute('aria-pressed')).toBe('false');

    // Every hour cell must display a non-color symbol and informative aria-label
    for (let i = 0; i < cells.length; i++) {
      const sym = cells[i].querySelectorAll('hourly-cell-symbol');
      expect(sym).toHaveLength(1);
      expect(sym[0].textContent).toBe(hourly[i].assessment.symbol);
      expect(cells[i].getAttribute('aria-label')).toContain(hourly[i].assessment.shortLabel);
    }

    // Clicking cell invokes callback and updates aria-pressed in place
    cells[3].click();
    expect(onSelectOffset).toHaveBeenCalledWith(3);

    timeline.update(hourly, 3, 'imperial');
    const afterCells = mount.querySelectorAll('hourly-cell');
    expect(afterCells[3]).toBe(cells[3]);
    expect(afterCells[0].getAttribute('aria-pressed')).toBe('false');
    expect(afterCells[3].getAttribute('aria-pressed')).toBe('true');
  });
});

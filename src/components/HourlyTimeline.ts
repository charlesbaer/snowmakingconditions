import { type UnitSystem, formatTempShort } from '../lib/psychrometrics';
import type { WeatherHourlyPoint } from '../lib/weather';

export interface HourlyDayGroup {
  dateKey: string;
  isToday: boolean;
  points: WeatherHourlyPoint[];
}

export interface HourlyTimelineOptions {
  onSelectOffset?: (offsetHours: number) => void;
  maxHours?: number;
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Group up to `maxHours` ordered hourly forecast points by calendar date.
 */
export function groupHourlyIntoDays(
  hourly: WeatherHourlyPoint[],
  maxHours = 72,
): HourlyDayGroup[] {
  if (hourly.length === 0 || maxHours <= 0) {
    return [];
  }
  const slice = hourly.slice(0, maxHours);
  const todayKey = slice[0].dateKey;
  const groups: HourlyDayGroup[] = [];

  for (const pt of slice) {
    let group = groups[groups.length - 1];
    if (!group || group.dateKey !== pt.dateKey) {
      group = {
        dateKey: pt.dateKey,
        isToday: pt.dateKey === todayKey,
        points: [],
      };
      groups.push(group);
    }
    group.points.push(pt);
  }

  return groups;
}

function parseDateParts(dateKey: string): { weekday: string; month: string; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, monthIdx, day, 12));
  if (!Number.isFinite(utc.getTime())) return null;
  return {
    weekday: WEEKDAY_NAMES[utc.getUTCDay()] ?? '',
    month: MONTH_NAMES[utc.getUTCMonth()] ?? '',
    day,
  };
}

function formatDayHeader(group: HourlyDayGroup): string {
  if (group.isToday) return 'Today';
  const parts = parseDateParts(group.dateKey);
  return parts ? `${parts.weekday} ${parts.month} ${parts.day}` : group.dateKey;
}

function formatLongHour(isoLocal: string, dateKey: string, isToday: boolean): string {
  const parts = isoLocal.split('T');
  const timePart = parts[1] ?? '';
  const hour = Number(timePart.split(':')[0]);
  if (!Number.isFinite(hour)) return isoLocal;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const dayParts = parseDateParts(dateKey);
  const dayPrefix = isToday ? 'Today' : dayParts?.weekday ?? dateKey;
  return `${dayPrefix} ${h12} ${suffix}`;
}

export function formatCompactHour(isoLocal: string, isFirst = false): string {
  if (isFirst) return 'Now';
  const timePart = isoLocal.split('T')[1] ?? '';
  const hour = Number(timePart.split(':')[0]);
  if (!Number.isFinite(hour)) return '';
  if (hour === 0) return '12a';
  if (hour === 6) return '6a';
  if (hour === 12) return '12p';
  if (hour === 18) return '6p';
  return '';
}

export class HourlyTimeline {
  private readonly container: HTMLElement;
  private readonly onSelectOffset?: (offsetHours: number) => void;
  private readonly maxHours: number;
  private renderKey = '';
  private cellButtons: Array<{ offsetHours: number; button: HTMLButtonElement }> = [];

  constructor(container: HTMLElement, options: HourlyTimelineOptions = {}) {
    this.container = container;
    this.onSelectOffset = options.onSelectOffset;
    this.maxHours = options.maxHours ?? 72;
  }

  public update(hourly: WeatherHourlyPoint[], activeOffsetHours: number, units: UnitSystem): void {
    if (hourly.length === 0) {
      this.renderKey = '';
      this.cellButtons = [];
      this.container.replaceChildren();
      this.container.hidden = true;
      return;
    }

    this.container.hidden = false;
    const first = hourly[0];
    const last = hourly[Math.min(hourly.length, this.maxHours) - 1];
    const nextKey = `${first.time}:${last.time}:${Math.min(hourly.length, this.maxHours)}:${units}`;

    if (nextKey === this.renderKey && this.cellButtons.length > 0) {
      this.syncPressed(activeOffsetHours);
      return;
    }

    this.renderKey = nextKey;
    this.cellButtons = [];

    const scrollWrap = document.createElement('div');
    scrollWrap.className = 'hourly-strip-scroll';
    scrollWrap.setAttribute('role', 'region');
    scrollWrap.setAttribute('aria-label', `${Math.min(hourly.length, this.maxHours)}-hour snowmaking timeline`);
    scrollWrap.setAttribute('tabindex', '0');

    const track = document.createElement('div');
    track.className = 'hourly-strip-track';

    const groups = groupHourlyIntoDays(hourly, this.maxHours);
    for (const group of groups) {
      const groupEl = document.createElement('div');
      groupEl.className = 'hourly-day-group';
      groupEl.setAttribute('data-date-key', group.dateKey);

      const header = document.createElement('div');
      header.className = 'hourly-day-header';
      header.textContent = formatDayHeader(group);
      groupEl.appendChild(header);

      const cells = document.createElement('div');
      cells.className = 'hourly-day-cells';

      for (const pt of group.points) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hourly-cell zone-${pt.assessment.id}`;
        btn.setAttribute('aria-pressed', String(pt.offsetHours === activeOffsetHours));
        btn.setAttribute('data-offset-hours', String(pt.offsetHours));

        const timeLabel = formatLongHour(pt.time, group.dateKey, group.isToday);
        const wbLabel = formatTempShort(pt.wetBulbC, units);
        btn.setAttribute(
          'aria-label',
          `${timeLabel}: ${pt.assessment.shortLabel}, ${wbLabel} wet-bulb`,
        );

        const sym = document.createElement('span');
        sym.className = 'hourly-cell-symbol';
        sym.setAttribute('aria-hidden', 'true');
        sym.textContent = pt.assessment.symbol;

        const hr = document.createElement('span');
        hr.className = 'hourly-cell-hour';
        hr.setAttribute('aria-hidden', 'true');
        const compact = formatCompactHour(pt.time, pt.offsetHours === hourly[0].offsetHours);
        hr.textContent = compact;

        btn.appendChild(sym);
        btn.appendChild(hr);
        btn.addEventListener('click', () => {
          this.onSelectOffset?.(pt.offsetHours);
        });

        this.cellButtons.push({ offsetHours: pt.offsetHours, button: btn });
        cells.appendChild(btn);
      }

      groupEl.appendChild(cells);
      track.appendChild(groupEl);
    }

    scrollWrap.appendChild(track);
    this.container.replaceChildren(scrollWrap);
  }

  private syncPressed(activeOffsetHours: number): void {
    for (const item of this.cellButtons) {
      item.button.setAttribute('aria-pressed', String(item.offsetHours === activeOffsetHours));
    }
  }
}

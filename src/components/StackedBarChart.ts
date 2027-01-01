import type { DailySnowmakingForecast } from '../lib/weather';

export interface StackedBarChartOptions {
  onSelectDay?: (day: DailySnowmakingForecast) => void;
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

function parseDateKey(dateKey: string): { weekday: string; month: string; day: number } | null {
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

export function formatDayLabel(dateKey: string, isToday: boolean): { title: string; subtitle: string } {
  if (isToday) {
    const parts = parseDateKey(dateKey);
    return {
      title: 'Today',
      subtitle: parts ? `${parts.month} ${parts.day}` : '',
    };
  }
  const parts = parseDateKey(dateKey);
  if (!parts) return { title: dateKey, subtitle: '' };
  return {
    title: parts.weekday,
    subtitle: `${parts.month} ${parts.day}`,
  };
}

export class StackedBarChart {
  private readonly container: HTMLElement;
  private readonly onSelectDay?: (day: DailySnowmakingForecast) => void;
  private renderKey = '';
  private dayButtons: Array<{ dateKey: string; button: HTMLButtonElement; day: DailySnowmakingForecast }> = [];

  constructor(container: HTMLElement, options: StackedBarChartOptions = {}) {
    this.container = container;
    this.onSelectDay = options.onSelectDay;
  }

  public update(daily: DailySnowmakingForecast[], activeDateKey: string): void {
    if (daily.length === 0) {
      this.renderKey = '';
      this.dayButtons = [];
      this.container.replaceChildren();
      this.container.hidden = true;
      return;
    }

    this.container.hidden = false;
    const nextKey = daily.map((d) => `${d.dateKey}:${d.totalHours}:${d.viableHours}:${d.optimalHours}:${d.goodHours}:${d.marginalHours}:${d.tooWarmHours}`).join('|');

    if (nextKey === this.renderKey && this.dayButtons.length > 0) {
      this.syncActive(activeDateKey);
      return;
    }

    this.renderKey = nextKey;
    this.dayButtons = [];

    const wrapper = document.createElement('div');
    wrapper.className = 'stacked-bar-chart-wrap';

    // Accessible description / legend
    const legend = document.createElement('div');
    legend.className = 'stacked-bar-legend';
    legend.setAttribute('aria-hidden', 'true');

    const categories = [
      { id: 'optimal', label: 'Optimal', symbol: '✦' },
      { id: 'good', label: 'Good', symbol: '●' },
      { id: 'marginal', label: 'Marginal', symbol: '▲' },
      { id: 'too-warm', label: 'Too Warm', symbol: '✕' },
    ];

    for (const cat of categories) {
      const item = document.createElement('span');
      item.className = 'stacked-bar-legend-item';

      const swatch = document.createElement('span');
      swatch.className = `stacked-bar-swatch zone-${cat.id}`;
      swatch.textContent = cat.symbol;

      const label = document.createElement('span');
      label.className = 'stacked-bar-legend-label';
      label.textContent = cat.label;

      item.appendChild(swatch);
      item.appendChild(label);
      legend.appendChild(item);
    }

    wrapper.appendChild(legend);

    // Days Grid
    const grid = document.createElement('div');
    grid.className = 'stacked-bar-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', `${daily.length}-day snowmaking hours by category`);

    for (const day of daily) {
      const isActive = day.dateKey === activeDateKey;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stacked-bar-day-btn';
      if (isActive) btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', String(isActive));
      btn.setAttribute('data-date-key', day.dateKey);

      const labels = formatDayLabel(day.dateKey, day.isToday);
      const ariaText = `${labels.title} (${labels.subtitle}): ${day.optimalHours}h optimal, ${day.goodHours}h good, ${day.marginalHours}h marginal, ${day.tooWarmHours}h too warm (${day.viableHours}h viable out of ${day.totalHours}h). Click to jump to forecast.`;
      btn.setAttribute('aria-label', ariaText);

      // Top info: Day title & viable badge
      const header = document.createElement('div');
      header.className = 'bar-day-header';

      const title = document.createElement('span');
      title.className = 'bar-day-title';
      title.textContent = labels.title;

      const sub = document.createElement('span');
      sub.className = 'bar-day-sub';
      sub.textContent = labels.subtitle;

      header.appendChild(title);
      header.appendChild(sub);
      btn.appendChild(header);

      // SVG Stacked Bar
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'stacked-bar-svg');
      svg.setAttribute('viewBox', '0 0 32 100');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');

      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      bg.setAttribute('class', 'stacked-bar-bg');
      bg.setAttribute('x', '2');
      bg.setAttribute('y', '0');
      bg.setAttribute('width', '28');
      bg.setAttribute('height', '100');
      bg.setAttribute('rx', '4');
      svg.appendChild(bg);

      // Total hours scale (0 to 100)
      const totalH = day.totalHours > 0 ? day.totalHours : 24;
      const scale = 100 / totalH;

      const hOpt = day.optimalHours * scale;
      const hGood = day.goodHours * scale;
      const hMarg = day.marginalHours * scale;
      const hWarm = day.tooWarmHours * scale;

      // Stack from bottom: Optimal (bottom) -> Good -> Marginal -> Too Warm (top)
      let currentY = 100;

      if (day.optimalHours > 0) {
        currentY -= hOpt;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('class', 'bar-seg zone-optimal');
        rect.setAttribute('x', '2');
        rect.setAttribute('y', currentY.toFixed(2));
        rect.setAttribute('width', '28');
        rect.setAttribute('height', hOpt.toFixed(2));
        rect.setAttribute('rx', '2');
        svg.appendChild(rect);
      }

      if (day.goodHours > 0) {
        currentY -= hGood;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('class', 'bar-seg zone-good');
        rect.setAttribute('x', '2');
        rect.setAttribute('y', currentY.toFixed(2));
        rect.setAttribute('width', '28');
        rect.setAttribute('height', hGood.toFixed(2));
        rect.setAttribute('rx', '2');
        svg.appendChild(rect);
      }

      if (day.marginalHours > 0) {
        currentY -= hMarg;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('class', 'bar-seg zone-marginal');
        rect.setAttribute('x', '2');
        rect.setAttribute('y', currentY.toFixed(2));
        rect.setAttribute('width', '28');
        rect.setAttribute('height', hMarg.toFixed(2));
        rect.setAttribute('rx', '2');
        svg.appendChild(rect);
      }

      if (day.tooWarmHours > 0) {
        currentY -= hWarm;
        const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('class', 'bar-seg zone-too-warm');
        rect.setAttribute('x', '2');
        rect.setAttribute('y', Math.max(0, currentY).toFixed(2));
        rect.setAttribute('width', '28');
        rect.setAttribute('height', hWarm.toFixed(2));
        rect.setAttribute('rx', '2');
        svg.appendChild(rect);
      }

      btn.appendChild(svg);

      // Footer: viable hours count
      const footer = document.createElement('div');
      footer.className = 'bar-day-footer';

      const viable = document.createElement('span');
      viable.className = `bar-day-viable zone-pill-${day.bestAssessment.id}`;
      viable.textContent = day.viableHours > 0 ? `${day.viableHours}h snow` : '0h snow';

      footer.appendChild(viable);
      btn.appendChild(footer);

      // Event listener
      btn.addEventListener('click', () => {
        this.syncActive(day.dateKey);
        this.onSelectDay?.(day);
      });

      this.dayButtons.push({ dateKey: day.dateKey, button: btn, day });
      grid.appendChild(btn);
    }

    wrapper.appendChild(grid);
    this.container.replaceChildren(wrapper);
  }

  public syncActive(activeDateKey: string): void {
    for (const item of this.dayButtons) {
      const isMatch = item.dateKey === activeDateKey;
      item.button.setAttribute('aria-pressed', String(isMatch));
      if (isMatch) {
        item.button.classList.add('is-active');
      } else {
        item.button.classList.remove('is-active');
      }
    }
  }
}

import {
  type UnitSystem,
  ZONE_THRESHOLDS_C,
  cToF,
  formatTempShort,
} from '../lib/psychrometrics';
import type { WeatherHourlyPoint } from '../lib/weather';

export interface WetBulbLineChartOptions {
  onHover?: (point: WeatherHourlyPoint | null) => void;
  onSelectOffset?: (offsetHours: number) => void;
}

export interface WetBulbLineChartState {
  units: UnitSystem;
  elevationMeters: number;
  resortLabel: string | null;
  hourly: WeatherHourlyPoint[];
  activeOffsetHours: number;
  hoverOffsetHours: number | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 880;
const VIEW_H = 440;
const MARGIN = { top: 40, right: 35, bottom: 50, left: 60 };
const PLOT_W = VIEW_W - MARGIN.left - MARGIN.right;
const PLOT_H = VIEW_H - MARGIN.top - MARGIN.bottom;

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  parent?: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (parent) parent.appendChild(node);
  return node;
}

function parseHourParts(isoLocal: string): { hour: number; label: string } {
  const timePart = isoLocal.split('T')[1] ?? '';
  const hour = Number(timePart.split(':')[0]);
  if (!Number.isFinite(hour)) return { hour: 0, label: '' };
  if (hour === 0) return { hour, label: '12a' };
  if (hour === 6) return { hour, label: '6a' };
  if (hour === 12) return { hour, label: '12p' };
  if (hour === 18) return { hour, label: '6p' };
  return { hour, label: '' };
}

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

function formatShortDay(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length < 3) return dateKey;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const month = MONTH_NAMES[monthIdx] ?? parts[1];
  return `${month} ${day}`;
}

export class WetBulbLineChart {
  private readonly container: HTMLElement;
  private readonly options: WetBulbLineChartOptions;
  private state: WetBulbLineChartState;

  constructor(
    container: HTMLElement,
    initialState: WetBulbLineChartState,
    options: WetBulbLineChartOptions = {},
  ) {
    this.container = container;
    this.state = initialState;
    this.options = options;
    this.render();
  }

  public update(partial: Partial<WetBulbLineChartState>): void {
    this.state = { ...this.state, ...partial };
    this.render();
  }

  public render(): void {
    const hourly = this.state.hourly;
    if (hourly.length === 0) {
      this.container.replaceChildren();
      const empty = document.createElement('div');
      empty.className = 'chart-empty-state';
      empty.textContent = 'Weather forecast data unavailable.';
      this.container.appendChild(empty);
      return;
    }

    const svg = el('svg', {
      viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
      class: 'line-chart-svg',
      role: 'img',
      'aria-label': `Hourly wet-bulb temperature line chart for ${this.state.resortLabel ?? 'selected resort'} with snowmaking category overlays`,
    });

    // Determine temperature range
    const isImperial = this.state.units === 'imperial';
    let minWb = hourly[0].wetBulbC;
    let maxWb = hourly[0].wetBulbC;

    for (const pt of hourly) {
      if (pt.wetBulbC < minWb) minWb = pt.wetBulbC;
      if (pt.wetBulbC > maxWb) maxWb = pt.wetBulbC;
    }

    // Ensure chart covers all 4 zones
    // In imperial: optimal <= 20°F, good 20-25°F, marginal 25-28°F, warm > 28°F
    // Baseline display range: at least 10°F to 35°F (-12°C to +2°C)
    const baselineMinC = isImperial ? ((10 - 32) * 5) / 9 : -12;
    const baselineMaxC = isImperial ? ((35 - 32) * 5) / 9 : 2;

    const chartMinC = Math.min(minWb - 1.5, baselineMinC);
    const chartMaxC = Math.max(maxWb + 1.5, baselineMaxC);
    const tempSpanC = chartMaxC - chartMinC;

    const yForTemp = (tempC: number): number => {
      const fraction = (chartMaxC - tempC) / tempSpanC;
      return MARGIN.top + Math.max(0, Math.min(1, fraction)) * PLOT_H;
    };

    const xForIndex = (index: number): number => {
      if (hourly.length <= 1) return MARGIN.left;
      return MARGIN.left + (index / (hourly.length - 1)) * PLOT_W;
    };

    // Category overlay thresholds
    const optThresholdY = yForTemp(ZONE_THRESHOLDS_C.optimalMaxC);
    const goodThresholdY = yForTemp(ZONE_THRESHOLDS_C.goodMaxC);
    const margThresholdY = yForTemp(ZONE_THRESHOLDS_C.marginalMaxC);
    const plotBottomY = MARGIN.top + PLOT_H;
    const plotTopY = MARGIN.top;

    // 1. Draw 4 Category Background Bands
    const zonesGroup = el('g', { class: 'line-chart-zones' }, svg);

    // Too Warm zone: plotTopY to margThresholdY
    if (margThresholdY > plotTopY) {
      el('rect', {
        class: 'line-chart-zone zone-too-warm',
        x: MARGIN.left,
        y: plotTopY,
        width: PLOT_W,
        height: Math.max(0, margThresholdY - plotTopY),
      }, zonesGroup);
    }

    // Marginal zone: margThresholdY to goodThresholdY
    if (goodThresholdY > margThresholdY) {
      el('rect', {
        class: 'line-chart-zone zone-marginal',
        x: MARGIN.left,
        y: margThresholdY,
        width: PLOT_W,
        height: Math.max(0, goodThresholdY - margThresholdY),
      }, zonesGroup);
    }

    // Good zone: goodThresholdY to optThresholdY
    if (optThresholdY > goodThresholdY) {
      el('rect', {
        class: 'line-chart-zone zone-good',
        x: MARGIN.left,
        y: goodThresholdY,
        width: PLOT_W,
        height: Math.max(0, optThresholdY - goodThresholdY),
      }, zonesGroup);
    }

    // Optimal zone: optThresholdY to plotBottomY
    if (plotBottomY > optThresholdY) {
      el('rect', {
        class: 'line-chart-zone zone-optimal',
        x: MARGIN.left,
        y: optThresholdY,
        width: PLOT_W,
        height: Math.max(0, plotBottomY - optThresholdY),
      }, zonesGroup);
    }

    // 2. Threshold Divider Lines & Category Labels on Right Margin
    const dividersGroup = el('g', { class: 'line-chart-dividers' }, svg);

    const thresholdLines = [
      { y: margThresholdY, label: isImperial ? '28°F Marginal limit' : '-2.2°C Marginal' },
      { y: goodThresholdY, label: isImperial ? '25°F Good limit' : '-3.9°C Good' },
      { y: optThresholdY, label: isImperial ? '20°F Optimal limit' : '-6.7°C Optimal' },
    ];

    for (const t of thresholdLines) {
      if (t.y >= plotTopY && t.y <= plotBottomY) {
        el('line', {
          class: 'line-chart-threshold-line',
          x1: MARGIN.left,
          y1: t.y,
          x2: MARGIN.left + PLOT_W,
          y2: t.y,
        }, dividersGroup);

        const lbl = el('text', {
          class: 'line-chart-threshold-label',
          x: MARGIN.left + PLOT_W - 6,
          y: t.y - 4,
          'text-anchor': 'end',
        }, dividersGroup);
        lbl.textContent = t.label;
      }
    }

    // 3. Grid Lines & Axis Labels
    const gridGroup = el('g', { class: 'line-chart-grid' }, svg);

    // Y-Axis Ticks (every 5°F or 2°C)
    const step = isImperial ? 5 : 2;
    const minVal = isImperial ? Math.ceil(cToF(chartMinC) / step) * step : Math.ceil(chartMinC / step) * step;
    const maxVal = isImperial ? Math.floor(cToF(chartMaxC) / step) * step : Math.floor(chartMaxC / step) * step;

    for (let v = minVal; v <= maxVal; v += step) {
      const c = isImperial ? ((v - 32) * 5) / 9 : v;
      const y = yForTemp(c);
      if (y >= plotTopY && y <= plotBottomY) {
        el('line', {
          class: 'line-chart-grid-h',
          x1: MARGIN.left,
          y1: y,
          x2: MARGIN.left + PLOT_W,
          y2: y,
        }, gridGroup);

        const text = el('text', {
          class: 'line-chart-tick-y',
          x: MARGIN.left - 8,
          y: y + 4,
          'text-anchor': 'end',
        }, gridGroup);
        text.textContent = `${v}°`;
      }
    }

    // Y-Axis Title
    const yTitle = el('text', {
      class: 'line-chart-axis-title',
      x: 18,
      y: MARGIN.top + PLOT_H / 2,
      transform: `rotate(-90 18 ${MARGIN.top + PLOT_H / 2})`,
      'text-anchor': 'middle',
    }, svg);
    yTitle.textContent = `Wet-Bulb Temperature (${isImperial ? '°F' : '°C'})`;

    // X-Axis Time / Date Ticks
    for (let i = 0; i < hourly.length; i++) {
      const pt = hourly[i];
      const x = xForIndex(i);
      const isDayBoundary = i > 0 && pt.dateKey !== hourly[i - 1].dateKey;

      if (isDayBoundary) {
        // Vertical day line
        el('line', {
          class: 'line-chart-day-divider',
          x1: x,
          y1: plotTopY,
          x2: x,
          y2: plotBottomY,
        }, gridGroup);

        // Day label above or below
        const dayText = el('text', {
          class: 'line-chart-day-label',
          x: x + 4,
          y: plotTopY + 14,
          'text-anchor': 'start',
        }, gridGroup);
        dayText.textContent = formatShortDay(pt.dateKey);
      }

      // Hour ticks: every 6 hours or at index 0
      const hourParts = parseHourParts(pt.time);
      if (hourParts.label || i === 0) {
        const text = el('text', {
          class: 'line-chart-tick-x',
          x,
          y: plotBottomY + 18,
          'text-anchor': 'middle',
        }, gridGroup);
        text.textContent = i === 0 ? 'Now' : hourParts.label;
      }
    }

    // 4. Wet-Bulb Temperature Line Path
    const pathGroup = el('g', { class: 'line-chart-path-group' }, svg);
    let pathD = '';

    for (let i = 0; i < hourly.length; i++) {
      const x = xForIndex(i);
      const y = yForTemp(hourly[i].wetBulbC);
      pathD += `${i === 0 ? 'M' : ' L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
    }

    el('path', {
      class: 'chart-line-wb',
      d: pathD,
      fill: 'none',
    }, pathGroup);

    // Milestone Dots (e.g. +12h, +24h, +48h, +72h)
    const milestoneHours = new Set([12, 24, 48, 72]);
    for (let i = 0; i < hourly.length; i++) {
      const pt = hourly[i];
      if (milestoneHours.has(pt.offsetHours)) {
        const x = xForIndex(i);
        const y = yForTemp(pt.wetBulbC);

        el('circle', {
          class: 'chart-forecast-dot',
          cx: x,
          cy: y,
          r: 3.5,
        }, pathGroup);

        const lbl = el('text', {
          class: 'chart-forecast-label',
          x,
          y: y - 8,
          'text-anchor': 'middle',
        }, pathGroup);
        lbl.textContent = `+${pt.offsetHours}h`;
      }
    }

    // 5. Active Offset Indicator & Hover Beacon
    const activeIndex = Math.max(
      0,
      hourly.findIndex((p) => p.offsetHours === this.state.activeOffsetHours),
    );
    const activePt = hourly[activeIndex] ?? hourly[0];
    const activeX = xForIndex(activeIndex);
    const activeY = yForTemp(activePt.wetBulbC);

    const activeGroup = el('g', { class: 'line-chart-active-group' }, svg);

    // Vertical cursor line
    el('line', {
      class: 'line-chart-cursor-line',
      x1: activeX,
      y1: plotTopY,
      x2: activeX,
      y2: plotBottomY,
    }, activeGroup);

    // Active marker dot
    el('circle', {
      class: `chart-marker-halo zone-${activePt.assessment.id}`,
      cx: activeX,
      cy: activeY,
      r: 8,
    }, activeGroup);

    el('circle', {
      class: `chart-marker-dot zone-${activePt.assessment.id}`,
      cx: activeX,
      cy: activeY,
      r: 4.5,
    }, activeGroup);

    // 6. Interactive Hit Target & Accessibility
    const hitTarget = el('rect', {
      class: 'chart-hit-target',
      x: MARGIN.left,
      y: plotTopY,
      width: PLOT_W,
      height: PLOT_H,
      fill: 'transparent',
      tabindex: '0',
      role: 'group',
      'aria-label': `Hourly wet-bulb chart. Currently at offset +${activePt.offsetHours}h, wet-bulb ${formatTempShort(activePt.wetBulbC, this.state.units)}, ${activePt.assessment.shortLabel}. Use left and right arrow keys to step through hours.`,
    }, svg);

    const handlePointerMove = (evt: MouseEvent): void => {
      const rect = svg.getBoundingClientRect();
      const scaleX = VIEW_W / rect.width;
      const svgX = (evt.clientX - rect.left) * scaleX;
      const clampedX = Math.max(MARGIN.left, Math.min(MARGIN.left + PLOT_W, svgX));
      const fraction = (clampedX - MARGIN.left) / PLOT_W;
      const index = Math.round(fraction * (hourly.length - 1));
      const pt = hourly[index];
      if (pt) {
        this.options.onHover?.(pt);
      }
    };

    hitTarget.addEventListener('mousemove', (e) => handlePointerMove(e as MouseEvent));
    hitTarget.addEventListener('mouseleave', () => {
      this.options.onHover?.(null);
    });

    hitTarget.addEventListener('click', (evt) => {
      const rect = svg.getBoundingClientRect();
      const scaleX = VIEW_W / rect.width;
      const svgX = ((evt as MouseEvent).clientX - rect.left) * scaleX;
      const clampedX = Math.max(MARGIN.left, Math.min(MARGIN.left + PLOT_W, svgX));
      const fraction = (clampedX - MARGIN.left) / PLOT_W;
      const index = Math.round(fraction * (hourly.length - 1));
      const pt = hourly[index];
      if (pt) {
        this.options.onSelectOffset?.(pt.offsetHours);
      }
    });

    hitTarget.addEventListener('keydown', (evt: Event) => {
      const keyEvt = evt as KeyboardEvent;
      if (keyEvt.key === 'ArrowRight') {
        keyEvt.preventDefault();
        const nextIndex = Math.min(hourly.length - 1, activeIndex + 1);
        this.options.onSelectOffset?.(hourly[nextIndex].offsetHours);
      } else if (keyEvt.key === 'ArrowLeft') {
        keyEvt.preventDefault();
        const prevIndex = Math.max(0, activeIndex - 1);
        this.options.onSelectOffset?.(hourly[prevIndex].offsetHours);
      } else if (keyEvt.key === 'Home') {
        keyEvt.preventDefault();
        this.options.onSelectOffset?.(hourly[0].offsetHours);
      } else if (keyEvt.key === 'End') {
        keyEvt.preventDefault();
        this.options.onSelectOffset?.(hourly[hourly.length - 1].offsetHours);
      }
    });

    this.container.replaceChildren(svg);
  }
}

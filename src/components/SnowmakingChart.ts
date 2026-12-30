import {
  type SnowmakingZoneId,
  type UnitSystem,
  ZONE_THRESHOLDS_C,
  cToF,
  classifySnowmaking,
  computeWetBulbC,
  fToC,
  formatTemp,
  formatTempShort,
  relativeHumidityForWetBulb,
} from '../lib/psychrometrics';
import type { WeatherHourlyPoint } from '../lib/weather';

export interface ChartPoint {
  tempC: number;
  rh: number;
}

export interface ChartState {
  units: UnitSystem;
  elevationMeters: number;
  resortLabel: string | null;
  current: ChartPoint | null;
  hourly: WeatherHourlyPoint[];
  showForecast: boolean;
  activeOffsetHours: number;
  pinned: ChartPoint | null;
  hover: ChartPoint | null;
}

export interface ChartCallbacks {
  onHover?: (point: ChartPoint | null) => void;
  onPin?: (point: ChartPoint) => void;
  onClearPin?: () => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_WIDTH = 880;
const VIEW_HEIGHT = 540;
const MARGIN = { top: 52, right: 32, bottom: 64, left: 66 };
const PLOT_W = VIEW_WIDTH - MARGIN.left - MARGIN.right;
const PLOT_H = VIEW_HEIGHT - MARGIN.top - MARGIN.bottom;
const SAMPLE_COUNT = 140;

const ZONE_FILL_VARS: Record<SnowmakingZoneId, string> = {
  optimal: 'var(--zone-optimal-fill)',
  good: 'var(--zone-good-fill)',
  marginal: 'var(--zone-marginal-fill)',
  'too-warm': 'var(--zone-warm-fill)',
};

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  parent?: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (parent) {
    parent.appendChild(node);
  }
  return node;
}

interface DomainBounds {
  minTempC: number;
  maxTempC: number;
  ticksC: number[];
  contours: Array<{ wetBulbC: number; label: string; emphasized: boolean }>;
}

function getDomainBounds(units: UnitSystem): DomainBounds {
  if (units === 'imperial') {
    const ticksF = [-5, 0, 5, 10, 15, 20, 25, 30, 32, 35, 40, 45, 50];
    return {
      minTempC: fToC(-5),
      maxTempC: fToC(50),
      ticksC: ticksF.map(fToC),
      contours: [
        { wetBulbC: fToC(15), label: '15°F', emphasized: false },
        { wetBulbC: ZONE_THRESHOLDS_C.optimalMaxC, label: '20°F', emphasized: true },
        { wetBulbC: ZONE_THRESHOLDS_C.goodMaxC, label: '25°F', emphasized: true },
        { wetBulbC: ZONE_THRESHOLDS_C.marginalMaxC, label: '28°F', emphasized: true },
        { wetBulbC: ZONE_THRESHOLDS_C.freezingC, label: '32°F', emphasized: false },
      ],
    };
  }

  return {
    minTempC: -20,
    maxTempC: 10,
    ticksC: [-20, -15, -10, -5, 0, 5, 10],
    contours: [
      { wetBulbC: -10, label: '−10°', emphasized: false },
      { wetBulbC: ZONE_THRESHOLDS_C.optimalMaxC, label: '−6.7°', emphasized: true },
      { wetBulbC: ZONE_THRESHOLDS_C.goodMaxC, label: '−3.9°', emphasized: true },
      { wetBulbC: ZONE_THRESHOLDS_C.marginalMaxC, label: '−2.2°', emphasized: true },
      { wetBulbC: ZONE_THRESHOLDS_C.freezingC, label: '0°', emphasized: false },
    ],
  };
}

function formatAxisTick(tempC: number, units: UnitSystem): string {
  if (units === 'imperial') {
    return `${Math.round(cToF(tempC))}°`;
  }
  const rounded = Math.round(tempC);
  return `${rounded < 0 ? '−' : ''}${Math.abs(rounded)}°`;
}

/**
 * Compute clamped upper-boundary RH (%) along [minTempC, maxTempC] for a given wet-bulb
 * threshold so stacked polygons seamlessly cover the entire plot rectangle with no gaps.
 */
function sampleThresholdCurve(
  wetBulbC: number,
  bounds: DomainBounds,
  elevationMeters: number,
): Array<{ tempC: number; rh: number }> {
  const pts: Array<{ tempC: number; rh: number }> = [];
  for (let i = 0; i <= SAMPLE_COUNT; i++) {
    const tempC = bounds.minTempC + ((bounds.maxTempC - bounds.minTempC) * i) / SAMPLE_COUNT;
    let rh: number;
    if (tempC <= wetBulbC) {
      rh = 100;
    } else {
      const exact = relativeHumidityForWetBulb(tempC, wetBulbC, elevationMeters);
      rh = exact === null ? 0 : exact;
    }
    pts.push({ tempC, rh: Math.max(0, Math.min(100, rh)) });
  }
  return pts;
}

/**
 * Build true iso-wet-bulb contour segment where the curve lives inside (0..100% RH).
 */
function sampleContourSegment(
  wetBulbC: number,
  bounds: DomainBounds,
  elevationMeters: number,
): Array<{ tempC: number; rh: number }> {
  const pts: Array<{ tempC: number; rh: number }> = [];
  const steps = 200;
  for (let i = 0; i <= steps; i++) {
    const tempC = bounds.minTempC + ((bounds.maxTempC - bounds.minTempC) * i) / steps;
    if (tempC < wetBulbC) continue;
    const rh = relativeHumidityForWetBulb(tempC, wetBulbC, elevationMeters);
    if (rh === null) continue;
    if (rh >= 0 && rh <= 100) {
      pts.push({ tempC, rh });
    }
  }
  // Ensure the contour cleanly anchors at RH=100% when Tw lies inside the chart
  if (wetBulbC >= bounds.minTempC && wetBulbC <= bounds.maxTempC) {
    if (pts.length === 0 || pts[0].tempC > wetBulbC) {
      pts.unshift({ tempC: wetBulbC, rh: 100 });
    }
  }
  return pts;
}

export interface LabelTarget {
  cx: number;
  cy: number;
  text: string;
}

export interface PointObstacle {
  x: number;
  y: number;
  r: number;
}

export interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PlacedForecastLabel {
  x: number;
  y: number;
  text: string;
  anchorX: number;
  anchorY: number;
  needsLeader: boolean;
  box: RectBox;
}

const LABEL_HALF_W = 17;
const LABEL_ASCENT = 11;
const LABEL_DESCENT = 3;
const LABEL_PAD = 3;

const CANDIDATE_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, -12],
  [0, 18],
  [24, 4],
  [-24, 4],
  [20, -11],
  [-20, -11],
  [20, 17],
  [-20, 17],
  [0, -23],
  [0, 29],
  [34, 4],
  [-34, 4],
];

function rectsOverlap(a: RectBox, b: RectBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function circleIntersectsRect(c: PointObstacle, r: RectBox): boolean {
  const closestX = Math.max(r.left, Math.min(c.x, r.right));
  const closestY = Math.max(r.top, Math.min(c.y, r.bottom));
  const dx = c.x - closestX;
  const dy = c.y - closestY;
  return dx * dx + dy * dy < c.r * c.r;
}

/**
 * Place forecast offset labels (+12h, +24h, +48h, +72h) without overlapping
 * plotted dots, callout badges, plot edges, or previously placed labels.
 */
export function placeForecastLabels(
  targets: LabelTarget[],
  pointObstacles: PointObstacle[],
  boxObstacles: RectBox[],
  plotBounds: RectBox,
): PlacedForecastLabel[] {
  const occupiedBoxes = [...boxObstacles];
  const placed: PlacedForecastLabel[] = [];

  for (const target of targets) {
    for (const [dx, dy] of CANDIDATE_OFFSETS) {
      const lx = target.cx + dx;
      const ly = target.cy + dy;
      const box: RectBox = {
        left: lx - LABEL_HALF_W,
        top: ly - LABEL_ASCENT,
        right: lx + LABEL_HALF_W,
        bottom: ly + LABEL_DESCENT,
      };

      if (
        box.left < plotBounds.left ||
        box.right > plotBounds.right ||
        box.top < plotBounds.top ||
        box.bottom > plotBounds.bottom
      ) {
        continue;
      }

      const padded: RectBox = {
        left: box.left - LABEL_PAD,
        top: box.top - LABEL_PAD,
        right: box.right + LABEL_PAD,
        bottom: box.bottom + LABEL_PAD,
      };

      if (occupiedBoxes.some((obs) => rectsOverlap(padded, obs))) {
        continue;
      }
      if (pointObstacles.some((pt) => circleIntersectsRect(pt, padded))) {
        continue;
      }

      occupiedBoxes.push(box);
      placed.push({
        x: lx,
        y: ly,
        text: target.text,
        anchorX: target.cx,
        anchorY: target.cy,
        needsLeader: Math.hypot(dx, dy) > 18,
        box,
      });
      break;
    }
  }

  return placed;
}

export class SnowmakingChart {
  private readonly container: HTMLElement;
  private readonly callbacks: ChartCallbacks;
  private readonly svg: SVGSVGElement;
  private readonly titleEl: SVGTitleElement;
  private readonly staticLayer: SVGGElement;
  private readonly forecastLayer: SVGGElement;
  private readonly markerLayer: SVGGElement;
  private readonly hoverLayer: SVGGElement;
  private readonly hitRect: SVGRectElement;
  private state: ChartState;
  private bounds: DomainBounds;
  private staticCacheKey = '';

  constructor(container: HTMLElement, initialState: ChartState, callbacks: ChartCallbacks = {}) {
    this.container = container;
    this.state = initialState;
    this.callbacks = callbacks;
    this.bounds = getDomainBounds(initialState.units);

    this.svg = el('svg', {
      viewBox: `0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`,
      class: 'psychro-chart-svg',
      role: 'img',
      'aria-label': 'Snowmaking conditions psychrometric chart',
    });

    this.titleEl = el('title', {}, this.svg);
    this.titleEl.textContent = 'Temperature versus relative humidity snowmaking chart';

    const defs = el('defs', {}, this.svg);
    const clip = el('clipPath', { id: 'chart-plot-clip' }, defs);
    el(
      'rect',
      {
        x: MARGIN.left,
        y: MARGIN.top,
        width: PLOT_W,
        height: PLOT_H,
        rx: 4,
      },
      clip,
    );

    this.staticLayer = el('g', { class: 'chart-static-layer' }, this.svg);
    this.forecastLayer = el(
      'g',
      { class: 'chart-forecast-layer', 'clip-path': 'url(#chart-plot-clip)' },
      this.svg,
    );
    this.hoverLayer = el('g', { class: 'chart-hover-layer' }, this.svg);
    this.markerLayer = el('g', { class: 'chart-marker-layer' }, this.svg);

    this.hitRect = el(
      'rect',
      {
        x: MARGIN.left,
        y: MARGIN.top,
        width: PLOT_W,
        height: PLOT_H,
        fill: 'transparent',
        class: 'chart-hit-target',
        tabindex: '0',
        role: 'group',
        'aria-label':
          'Interactive snowmaking chart. Use arrow keys to inspect conditions, Shift plus arrows for larger steps, Enter or Space to pin a what-if point, Escape to clear.',
      },
      this.svg,
    );

    this.container.replaceChildren();
    this.container.appendChild(this.svg);

    this.bindPointerEvents();
    this.bindKeyboardEvents();
    this.render();
  }

  public update(next: Partial<ChartState>): void {
    this.state = { ...this.state, ...next };
    this.bounds = getDomainBounds(this.state.units);
    this.render();
  }

  private xScale(tempC: number): number {
    const t = (tempC - this.bounds.minTempC) / (this.bounds.maxTempC - this.bounds.minTempC);
    return MARGIN.left + t * PLOT_W;
  }

  private yScale(rh: number): number {
    return MARGIN.top + (1 - rh / 100) * PLOT_H;
  }

  private clientToChartPoint(clientX: number, clientY: number): ChartPoint | null {
    const rect = this.svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const svgX = ((clientX - rect.left) / rect.width) * VIEW_WIDTH;
    const svgY = ((clientY - rect.top) / rect.height) * VIEW_HEIGHT;

    if (
      svgX < MARGIN.left ||
      svgX > MARGIN.left + PLOT_W ||
      svgY < MARGIN.top ||
      svgY > MARGIN.top + PLOT_H
    ) {
      return null;
    }

    const tx = (svgX - MARGIN.left) / PLOT_W;
    const ty = 1 - (svgY - MARGIN.top) / PLOT_H;
    const tempC = this.bounds.minTempC + tx * (this.bounds.maxTempC - this.bounds.minTempC);
    const rh = Math.max(0, Math.min(100, ty * 100));
    return { tempC, rh };
  }

  private bindPointerEvents(): void {
    this.hitRect.addEventListener('pointermove', (event) => {
      const pt = this.clientToChartPoint(event.clientX, event.clientY);
      this.state.hover = pt;
      this.renderHover();
      this.callbacks.onHover?.(pt);
    });

    this.hitRect.addEventListener('pointerleave', () => {
      this.state.hover = null;
      this.renderHover();
      this.callbacks.onHover?.(null);
    });

    this.hitRect.addEventListener('click', (event) => {
      const pt = this.clientToChartPoint(event.clientX, event.clientY);
      if (!pt) return;
      this.state.pinned = pt;
      this.renderMarkers();
      this.callbacks.onPin?.(pt);
    });
  }

  private clampPoint(pt: ChartPoint): ChartPoint {
    return {
      tempC: Math.max(this.bounds.minTempC, Math.min(this.bounds.maxTempC, pt.tempC)),
      rh: Math.max(0, Math.min(100, pt.rh)),
    };
  }

  private getKeyboardSeedPoint(): ChartPoint {
    return this.clampPoint(
      this.state.hover ?? this.state.pinned ?? this.state.current ?? { tempC: fToC(25), rh: 50 },
    );
  }

  private bindKeyboardEvents(): void {
    this.hitRect.addEventListener('focus', () => {
      const pt = this.getKeyboardSeedPoint();
      this.state.hover = pt;
      this.renderHover();
      this.callbacks.onHover?.(pt);
    });

    this.hitRect.addEventListener('blur', () => {
      this.state.hover = null;
      this.renderHover();
      this.callbacks.onHover?.(null);
    });

    this.hitRect.addEventListener('keydown', (event) => {
      const ke = event as KeyboardEvent;
      const tempStep =
        this.state.units === 'imperial'
          ? (ke.shiftKey ? 5 : 1) * (5 / 9)
          : ke.shiftKey
            ? 2
            : 0.5;
      const rhStep = ke.shiftKey ? 10 : 2;
      const current = this.getKeyboardSeedPoint();

      if (ke.key === 'ArrowLeft') {
        ke.preventDefault();
        const next = this.clampPoint({ tempC: current.tempC - tempStep, rh: current.rh });
        this.state.hover = next;
        this.renderHover();
        this.callbacks.onHover?.(next);
      } else if (ke.key === 'ArrowRight') {
        ke.preventDefault();
        const next = this.clampPoint({ tempC: current.tempC + tempStep, rh: current.rh });
        this.state.hover = next;
        this.renderHover();
        this.callbacks.onHover?.(next);
      } else if (ke.key === 'ArrowUp') {
        ke.preventDefault();
        const next = this.clampPoint({ tempC: current.tempC, rh: current.rh + rhStep });
        this.state.hover = next;
        this.renderHover();
        this.callbacks.onHover?.(next);
      } else if (ke.key === 'ArrowDown') {
        ke.preventDefault();
        const next = this.clampPoint({ tempC: current.tempC, rh: current.rh - rhStep });
        this.state.hover = next;
        this.renderHover();
        this.callbacks.onHover?.(next);
      } else if (ke.key === 'Enter' || ke.key === ' ') {
        ke.preventDefault();
        const pinned = { ...current };
        this.state.pinned = pinned;
        this.renderMarkers();
        this.callbacks.onPin?.(pinned);
      } else if (ke.key === 'Escape') {
        this.state.pinned = null;
        this.state.hover = null;
        this.renderHover();
        this.renderMarkers();
        this.callbacks.onHover?.(null);
        this.callbacks.onClearPin?.();
      }
    });
  }

  private buildBandPath(
    upperPts: Array<{ tempC: number; rh: number }>,
    lowerPts: Array<{ tempC: number; rh: number }>,
  ): string {
    const commands: string[] = [];
    for (let i = 0; i < upperPts.length; i++) {
      const x = this.xScale(upperPts[i].tempC).toFixed(2);
      const y = this.yScale(upperPts[i].rh).toFixed(2);
      commands.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`);
    }
    for (let i = lowerPts.length - 1; i >= 0; i--) {
      const x = this.xScale(lowerPts[i].tempC).toFixed(2);
      const y = this.yScale(lowerPts[i].rh).toFixed(2);
      commands.push(`L ${x} ${y}`);
    }
    commands.push('Z');
    return commands.join(' ');
  }

  private renderStatic(): void {
    const cacheKey = `${this.state.units}:${this.state.elevationMeters}`;
    if (cacheKey === this.staticCacheKey) return;
    this.staticCacheKey = cacheKey;

    this.staticLayer.replaceChildren();

    const clipped = el('g', { 'clip-path': 'url(#chart-plot-clip)' }, this.staticLayer);

    // Base fill covers Too Warm region
    el(
      'rect',
      {
        x: MARGIN.left,
        y: MARGIN.top,
        width: PLOT_W,
        height: PLOT_H,
        fill: ZONE_FILL_VARS['too-warm'],
      },
      clipped,
    );

    const floorCurve: Array<{ tempC: number; rh: number }> = [
      { tempC: this.bounds.minTempC, rh: 0 },
      { tempC: this.bounds.maxTempC, rh: 0 },
    ];
    const optimalCurve = sampleThresholdCurve(
      ZONE_THRESHOLDS_C.optimalMaxC,
      this.bounds,
      this.state.elevationMeters,
    );
    const goodCurve = sampleThresholdCurve(
      ZONE_THRESHOLDS_C.goodMaxC,
      this.bounds,
      this.state.elevationMeters,
    );
    const marginalCurve = sampleThresholdCurve(
      ZONE_THRESHOLDS_C.marginalMaxC,
      this.bounds,
      this.state.elevationMeters,
    );

    // Paint stacked bands from widest (marginal) to coldest (optimal)
    el(
      'path',
      {
        d: this.buildBandPath(marginalCurve, floorCurve),
        fill: ZONE_FILL_VARS.marginal,
      },
      clipped,
    );
    el(
      'path',
      {
        d: this.buildBandPath(goodCurve, floorCurve),
        fill: ZONE_FILL_VARS.good,
      },
      clipped,
    );
    el(
      'path',
      {
        d: this.buildBandPath(optimalCurve, floorCurve),
        fill: ZONE_FILL_VARS.optimal,
      },
      clipped,
    );

    // Horizontal RH gridlines
    for (let rh = 0; rh <= 100; rh += 20) {
      const y = this.yScale(rh);
      el(
        'line',
        {
          x1: MARGIN.left,
          y1: y,
          x2: MARGIN.left + PLOT_W,
          y2: y,
          class: 'chart-grid-line',
        },
        clipped,
      );
      const tick = el(
        'text',
        {
          x: MARGIN.left - 10,
          y: y + 4,
          'text-anchor': 'end',
          class: 'chart-axis-tick',
        },
        this.staticLayer,
      );
      tick.textContent = `${rh}%`;
    }

    // Vertical temperature gridlines & ticks
    for (const tickC of this.bounds.ticksC) {
      const x = this.xScale(tickC);
      const isFreezing = Math.abs(tickC - ZONE_THRESHOLDS_C.freezingC) < 0.05;
      if (isFreezing) continue; // drawn separately with annotation

      el(
        'line',
        {
          x1: x,
          y1: MARGIN.top,
          x2: x,
          y2: MARGIN.top + PLOT_H,
          class: 'chart-grid-line',
        },
        clipped,
      );

      // Avoid crowded label right next to 32°F in imperial
      if (this.state.units === 'imperial') {
        const tf = Math.round(cToF(tickC));
        if (tf === 30) continue;
      }

      const tick = el(
        'text',
        {
          x,
          y: MARGIN.top + PLOT_H + 22,
          'text-anchor': 'middle',
          class: 'chart-axis-tick',
        },
        this.staticLayer,
      );
      tick.textContent = formatAxisTick(tickC, this.state.units);
    }

    // Iso-wet-bulb contour lines with collision-free top labels
    const wbHeader = el(
      'text',
      {
        x: MARGIN.left,
        y: 19,
        'text-anchor': 'start',
        class: 'chart-wb-header',
      },
      this.staticLayer,
    );
    wbHeader.textContent =
      this.state.units === 'imperial'
        ? 'Constant Wet-Bulb Lines (°F)'
        : 'Constant Wet-Bulb Lines (°C)';

    const topLabels: Array<{ x: number; text: string; emphasized: boolean }> = [];
    for (const contour of this.bounds.contours) {
      const pts = sampleContourSegment(contour.wetBulbC, this.bounds, this.state.elevationMeters);
      if (pts.length < 2) continue;

      const d = pts
        .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${this.xScale(pt.tempC).toFixed(2)} ${this.yScale(pt.rh).toFixed(2)}`)
        .join(' ');

      el(
        'path',
        {
          d,
          fill: 'none',
          class: contour.emphasized ? 'chart-contour-major' : 'chart-contour-minor',
        },
        clipped,
      );

      // Anchor label at the top edge (RH=100%)
      const anchorX = this.xScale(pts[0].tempC);
      if (anchorX >= MARGIN.left + 12 && anchorX <= MARGIN.left + PLOT_W - 12) {
        topLabels.push({ x: anchorX, text: contour.label, emphasized: contour.emphasized });
      }
    }

    // Spread nearby labels slightly left/right so adjacent wet-bulb tags never touch
    const minLabelGap = 48;
    for (let i = 1; i < topLabels.length; i++) {
      const prev = topLabels[i - 1];
      const curr = topLabels[i];
      const gap = curr.x - prev.x;
      if (gap < minLabelGap) {
        const push = (minLabelGap - gap) * 0.5;
        prev.x -= push * 0.45;
        curr.x += push * 0.55;
      }
    }
    for (const item of topLabels) {
      const clampedX = Math.max(MARGIN.left + 18, Math.min(MARGIN.left + PLOT_W - 18, item.x));
      const label = el(
        'text',
        {
          x: clampedX,
          y: MARGIN.top - 10,
          'text-anchor': 'middle',
          class: item.emphasized ? 'chart-contour-label-major' : 'chart-contour-label-minor',
        },
        this.staticLayer,
      );
      label.textContent = item.text;
    }

    // Freezing dry-bulb vertical reference line (32°F / 0°C)
    const freezeX = this.xScale(ZONE_THRESHOLDS_C.freezingC);
    el(
      'line',
      {
        x1: freezeX,
        y1: MARGIN.top,
        x2: freezeX,
        y2: MARGIN.top + PLOT_H,
        class: 'chart-freezing-line',
      },
      clipped,
    );
    const freezeTick = el(
      'text',
      {
        x: freezeX,
        y: MARGIN.top + PLOT_H + 22,
        'text-anchor': 'middle',
        class: 'chart-axis-tick chart-axis-tick-freeze',
      },
      this.staticLayer,
    );
    freezeTick.textContent = this.state.units === 'imperial' ? '32°' : '0°';

    // Annotation noting dry-air snowmaking above freezing
    const noteX = Math.min(MARGIN.left + PLOT_W - 8, freezeX + 12);
    const noteLabel = el(
      'text',
      {
        x: noteX,
        y: MARGIN.top + PLOT_H - 14,
        'text-anchor': 'start',
        class: 'chart-annotation',
      },
      this.staticLayer,
    );
    noteLabel.textContent =
      this.state.units === 'imperial'
        ? 'Dry air allows snowmaking above 32°F'
        : 'Dry air allows snowmaking above 0°C';

    // Calm watermark-style zone labels positioned inside each band
    const zoneLabels: Array<{ text: string; tempC: number; rh: number; cls: string }> = [
      {
        text: 'OPTIMAL',
        tempC: this.state.units === 'imperial' ? fToC(6) : -14.5,
        rh: 30,
        cls: 'chart-zone-label-optimal',
      },
      {
        text: 'GOOD',
        tempC: this.state.units === 'imperial' ? fToC(25.5) : -3.8,
        rh: 56,
        cls: 'chart-zone-label-good',
      },
      {
        text: 'MARGINAL',
        tempC: this.state.units === 'imperial' ? fToC(36) : 2.2,
        rh: 24,
        cls: 'chart-zone-label-marginal',
      },
      {
        text: 'TOO WARM',
        tempC: this.state.units === 'imperial' ? fToC(42) : 5.6,
        rh: 68,
        cls: 'chart-zone-label-warm',
      },
    ];

    for (const zl of zoneLabels) {
      const zt = el(
        'text',
        {
          x: this.xScale(zl.tempC),
          y: this.yScale(zl.rh),
          'text-anchor': 'middle',
          class: `chart-zone-label ${zl.cls}`,
        },
        this.staticLayer,
      );
      zt.textContent = zl.text;
    }

    // Plot border
    el(
      'rect',
      {
        x: MARGIN.left,
        y: MARGIN.top,
        width: PLOT_W,
        height: PLOT_H,
        fill: 'none',
        rx: 4,
        class: 'chart-plot-frame',
      },
      this.staticLayer,
    );

    // Axis titles
    const xTitle = el(
      'text',
      {
        x: MARGIN.left + PLOT_W / 2,
        y: VIEW_HEIGHT - 16,
        'text-anchor': 'middle',
        class: 'chart-axis-title',
      },
      this.staticLayer,
    );
    xTitle.textContent =
      this.state.units === 'imperial' ? 'Air Temperature (°F)' : 'Air Temperature (°C)';

    const yTitle = el(
      'text',
      {
        x: 19,
        y: MARGIN.top + PLOT_H / 2,
        'text-anchor': 'middle',
        transform: `rotate(-90 19 ${MARGIN.top + PLOT_H / 2})`,
        class: 'chart-axis-title',
      },
      this.staticLayer,
    );
    yTitle.textContent = 'Relative Humidity (%)';
  }

  private computeCalloutLayout(): {
    tempC: number;
    rh: number;
    wetBulbC: number;
    assessment: ReturnType<typeof classifySnowmaking>;
    cx: number;
    cy: number;
    bx: number;
    by: number;
    badgeWidth: number;
    badgeHeight: number;
    labelText: string;
  } | null {
    if (!this.state.current) return null;

    const { tempC, rh } = this.state.current;
    const wetBulbC = computeWetBulbC(tempC, rh, this.state.elevationMeters);
    const assessment = classifySnowmaking(wetBulbC);
    const clampedLow = tempC < this.bounds.minTempC;
    const clampedHigh = tempC > this.bounds.maxTempC;
    const displayTempC = clampedLow
      ? this.bounds.minTempC
      : clampedHigh
        ? this.bounds.maxTempC
        : tempC;
    const cx = this.xScale(displayTempC);
    const cy = this.yScale(rh);

    const offPrefix = clampedLow ? '← ' : '';
    const offSuffix = clampedHigh ? ' →' : '';
    const baseName = this.state.resortLabel ?? 'Current';
    const shortName = baseName.length > 20 ? `${baseName.slice(0, 18)}…` : baseName;
    const offsetTag =
      this.state.activeOffsetHours > 0 ? ` (+${this.state.activeOffsetHours}h)` : '';
    const labelText = `${offPrefix}${shortName}${offsetTag} · ${formatTempShort(tempC, this.state.units)} / ${Math.round(rh)}%${offSuffix}`;

    const badgeWidth = Math.max(136, labelText.length * 7.1 + 22);
    const badgeHeight = 28;
    const preferLeft = cx > MARGIN.left + PLOT_W * 0.56;
    const preferBelow = cy < MARGIN.top + 48;

    let bx = preferLeft ? cx - badgeWidth - 14 : cx + 14;
    let by = preferBelow ? cy + 12 : cy - badgeHeight - 10;

    bx = Math.max(MARGIN.left + 4, Math.min(MARGIN.left + PLOT_W - badgeWidth - 4, bx));
    by = Math.max(MARGIN.top + 4, Math.min(MARGIN.top + PLOT_H - badgeHeight - 4, by));

    return {
      tempC,
      rh,
      wetBulbC,
      assessment,
      cx,
      cy,
      bx,
      by,
      badgeWidth,
      badgeHeight,
      labelText,
    };
  }

  private renderForecast(): void {
    this.forecastLayer.replaceChildren();
    if (!this.state.showForecast || this.state.hourly.length < 2) {
      return;
    }

    const pts = this.state.hourly;
    const baseOffset = pts[0].offsetHours;
    const keyRelativeOffsets = new Set([12, 24, 48, 72]);

    const pointObstacles: PointObstacle[] = [];
    const boxObstacles: RectBox[] = [];
    const labelTargets: LabelTarget[] = [];

    const callout = this.computeCalloutLayout();
    if (callout) {
      pointObstacles.push({ x: callout.cx, y: callout.cy, r: 10 });
      boxObstacles.push({
        left: callout.bx - 6,
        top: callout.by - 6,
        right: callout.bx + callout.badgeWidth + 6,
        bottom: callout.by + callout.badgeHeight + 6,
      });
    }

    if (this.state.pinned) {
      const p = this.state.pinned;
      if (p.tempC >= this.bounds.minTempC && p.tempC <= this.bounds.maxTempC) {
        pointObstacles.push({ x: this.xScale(p.tempC), y: this.yScale(p.rh), r: 9 });
      }
    }

    for (const pt of pts) {
      if (pt.tempC < this.bounds.minTempC || pt.tempC > this.bounds.maxTempC) continue;
      const cx = this.xScale(pt.tempC);
      const cy = this.yScale(pt.rh);
      const rel = pt.offsetHours - baseOffset;

      if (keyRelativeOffsets.has(rel)) {
        el(
          'circle',
          { cx, cy, r: 3.6, class: 'chart-forecast-dot' },
          this.forecastLayer,
        );
        pointObstacles.push({ x: cx, y: cy, r: 5.5 });
        labelTargets.push({ cx, cy, text: `+${rel}h` });
      } else if (rel % 3 === 0) {
        el(
          'circle',
          { cx, cy, r: 1.7, class: 'chart-forecast-dot-minor' },
          this.forecastLayer,
        );
        pointObstacles.push({ x: cx, y: cy, r: 3.5 });
      }
    }

    const plotBounds: RectBox = {
      left: MARGIN.left + 2,
      top: MARGIN.top + 2,
      right: MARGIN.left + PLOT_W - 2,
      bottom: MARGIN.top + PLOT_H - 2,
    };

    const placed = placeForecastLabels(labelTargets, pointObstacles, boxObstacles, plotBounds);
    for (const item of placed) {
      if (item.needsLeader) {
        el(
          'line',
          {
            x1: item.anchorX,
            y1: item.anchorY,
            x2: item.x,
            y2: item.y - 3,
            class: 'chart-forecast-leader',
          },
          this.forecastLayer,
        );
      }
      const hourLabel = el(
        'text',
        {
          x: item.x,
          y: item.y,
          'text-anchor': 'middle',
          class: 'chart-forecast-label',
        },
        this.forecastLayer,
      );
      hourLabel.textContent = item.text;
    }
  }

  private renderMarkers(): void {
    this.markerLayer.replaceChildren();

    // Pinned what-if marker
    if (this.state.pinned) {
      const p = this.state.pinned;
      if (p.tempC >= this.bounds.minTempC && p.tempC <= this.bounds.maxTempC) {
        const px = this.xScale(p.tempC);
        const py = this.yScale(p.rh);
        el(
          'circle',
          { cx: px, cy: py, r: 7, class: 'chart-pin-ring' },
          this.markerLayer,
        );
        el(
          'circle',
          { cx: px, cy: py, r: 3, class: 'chart-pin-core' },
          this.markerLayer,
        );
      }
    }

    const layout = this.computeCalloutLayout();
    if (!layout) return;

    const { tempC, rh, wetBulbC, assessment, cx, cy, bx, by, badgeWidth, badgeHeight, labelText } =
      layout;

    // Marker halo + dot
    el('circle', { cx, cy, r: 16, class: `chart-marker-halo zone-${assessment.id}` }, this.markerLayer);
    el('circle', { cx, cy, r: 7.5, class: `chart-marker-dot zone-${assessment.id}` }, this.markerLayer);

    const badgeGroup = el('g', { class: 'chart-callout' }, this.markerLayer);
    el(
      'rect',
      {
        x: bx,
        y: by,
        width: badgeWidth,
        height: badgeHeight,
        rx: 6,
        class: 'chart-callout-bg',
      },
      badgeGroup,
    );
    const textEl = el(
      'text',
      {
        x: bx + badgeWidth / 2,
        y: by + 18,
        'text-anchor': 'middle',
        class: 'chart-callout-text',
      },
      badgeGroup,
    );
    textEl.textContent = labelText;

    // Update accessible SVG summary
    const timeContext =
      this.state.activeOffsetHours > 0
        ? `forecast +${this.state.activeOffsetHours} hours`
        : 'current conditions';
    const aria = `${this.state.resortLabel ?? 'Resort'} ${timeContext}: ${formatTemp(tempC, this.state.units)}, ${Math.round(rh)}% relative humidity, wet-bulb ${formatTemp(wetBulbC, this.state.units)}. Status: ${assessment.label}.`;
    this.svg.setAttribute('aria-label', aria);
    this.titleEl.textContent = aria;
  }

  private renderHover(): void {
    this.hoverLayer.replaceChildren();
    const pt = this.state.hover;
    if (!pt) return;

    const hx = this.xScale(pt.tempC);
    const hy = this.yScale(pt.rh);

    el(
      'line',
      {
        x1: hx,
        y1: MARGIN.top,
        x2: hx,
        y2: MARGIN.top + PLOT_H,
        class: 'chart-crosshair',
      },
      this.hoverLayer,
    );
    el(
      'line',
      {
        x1: MARGIN.left,
        y1: hy,
        x2: MARGIN.left + PLOT_W,
        y2: hy,
        class: 'chart-crosshair',
      },
      this.hoverLayer,
    );
    el(
      'circle',
      {
        cx: hx,
        cy: hy,
        r: 4.5,
        class: 'chart-crosshair-dot',
      },
      this.hoverLayer,
    );
  }

  private render(): void {
    this.renderStatic();
    this.renderForecast();
    this.renderHover();
    this.renderMarkers();
  }
}

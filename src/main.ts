import './styles/main.css';

import {
  type ElevationBand,
  type NearestResortResult,
  type Resort,
  findNearestResorts,
  getAllResorts,
  getPackIdForResort,
  getPacks,
  getResortById,
  getResortElevationMeters,
  getSubregions,
} from './data/resorts';
import { DEFAULT_RESORT_ID, resolveInitialResort } from './data/resorts/selection';
import { HourlyTimeline } from './components/HourlyTimeline';
import { StackedBarChart } from './components/StackedBarChart';
import { type ChartPoint, SnowmakingChart } from './components/SnowmakingChart';
import { WetBulbLineChart } from './components/WetBulbLineChart';
import {
  type SnowmakingAssessment,
  type UnitSystem,
  ZONE_THRESHOLDS_C,
  cToF,
  classifySnowmaking,
  computeWetBulbC,
  fToC,
  formatDistance,
  formatElevation,
  formatTemp,
  formatTempShort,
  formatWind,
} from './lib/psychrometrics';
import { buildShareUrl, formatDocumentTitle, resolveInitialBand } from './lib/urlState';
import { scrollIntoViewIfNeeded } from './lib/viewport';
import { initAnalytics } from './lib/analytics';
import { setupAnchorNavigation } from './lib/anchorNav';
import {
  getFocusedDateKey,
  restoreFocusedDateKey,
  updatePressedInPlace,
} from './lib/dayButtons';
import {
  HIGH_WIND_THRESHOLD_KMH,
  type ResortWeather,
  computeTimelineDaySpans,
  describeWeatherError,
  fetchResortWeather,
  findNextSnowmakingWindow,
  formatDataAge,
  formatSnowmakingWindowMessage,
  formatTimezoneShort,
  formatUpdatedTime,
  getActiveWindowDuration,
  getChartCaptionText,
  getProbeHintText,
  isWeatherStale,
} from './lib/weather';

type ThemePreference = 'auto' | 'light' | 'dark';

const STORAGE_KEYS = {
  resortId: 'snowmaking.resortId',
  units: 'snowmaking.units',
  theme: 'snowmaking.theme',
  band: 'snowmaking.band',
  showForecast: 'snowmaking.showForecast',
} as const;

interface AppState {
  packId: string;
  region: string;
  resortId: string;
  units: UnitSystem;
  theme: ThemePreference;
  band: ElevationBand;
  showForecast: boolean;
  sliderOffset: number;
  weather: ResortWeather | null;
  weatherLoading: boolean;
  weatherError: string | null;
  weatherErrorCanRetry: boolean;
  userCoords: { lat: number; lon: number } | null;
  nearest: NearestResortResult[];
  hoverPoint: ChartPoint | null;
  pinnedPoint: ChartPoint | null;
  chartMode: 'line' | 'psychrometric';
}

interface ActiveWeatherPoint {
  isLive: boolean;
  tempC: number;
  rh: number;
  wetBulbC: number;
  windKmh: number;
  weatherLabel: string;
  assessment: SnowmakingAssessment;
  time: string;
  dateKey: string;
  offsetHours: number;
  timezone: string;
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}

function mustEl<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing required DOM element #${id}`);
  return node as T;
}

// DOM References
const dom = {
  controlBar: document.querySelector<HTMLElement>('.control-bar')!,
  packFilterWrap: mustEl<HTMLElement>('pack-filter-wrap'),
  packSelect: mustEl<HTMLSelectElement>('pack-select'),
  regionSelect: mustEl<HTMLSelectElement>('region-select'),
  resortSelect: mustEl<HTMLSelectElement>('resort-select'),
  resortLinkFeedback: mustEl<HTMLElement>('resort-link-feedback'),
  locateBtn: mustEl<HTMLButtonElement>('locate-btn'),
  locateBtnLabel: mustEl<HTMLElement>('locate-btn-label'),
  locationFeedback: mustEl<HTMLElement>('location-feedback'),
  unitsImperial: mustEl<HTMLInputElement>('units-imperial'),
  unitsMetric: mustEl<HTMLInputElement>('units-metric'),
  themeSelect: mustEl<HTMLSelectElement>('theme-select'),
  bandBase: mustEl<HTMLInputElement>('band-base'),
  bandMid: mustEl<HTMLInputElement>('band-mid'),
  bandSummit: mustEl<HTMLInputElement>('band-summit'),
  forecastToggle: mustEl<HTMLInputElement>('forecast-toggle'),
  forecastSlider: mustEl<HTMLInputElement>('forecast-slider'),
  forecastBarChart: mustEl<HTMLElement>('forecast-bar-chart'),
  hourlyTimeline: mustEl<HTMLElement>('hourly-timeline'),
  sliderReadout: mustEl<HTMLOutputElement>('slider-readout'),
  resetNowBtn: mustEl<HTMLButtonElement>('reset-now-btn'),
  sliderDateTicks: mustEl<HTMLElement>('slider-date-ticks'),
  refreshBtn: mustEl<HTMLButtonElement>('refresh-btn'),
  retryBtn: mustEl<HTMLButtonElement>('retry-btn'),
  weatherError: mustEl<HTMLElement>('weather-error'),
  weatherErrorText: mustEl<HTMLElement>('weather-error-text'),
  chartMount: mustEl<HTMLElement>('chart-mount'),
  chartElevationNote: mustEl<HTMLElement>('chart-elevation-note'),
  chartCaption: mustEl<HTMLElement>('chart-caption'),
  chartModeLine: mustEl<HTMLInputElement>('chart-mode-line'),
  chartModePsychrometric: mustEl<HTMLInputElement>('chart-mode-psychrometric'),
  probeText: mustEl<HTMLElement>('probe-text'),
  clearPinBtn: mustEl<HTMLButtonElement>('clear-pin-btn'),
  whatifControls: mustEl<HTMLElement>('whatif-controls'),
  whatifTempLabel: mustEl<HTMLElement>('whatif-temp-label'),
  whatifTemp: mustEl<HTMLInputElement>('whatif-temp'),
  whatifRh: mustEl<HTMLInputElement>('whatif-rh'),
  whatifPinBtn: mustEl<HTMLButtonElement>('whatif-pin-btn'),
  resortName: mustEl<HTMLElement>('inspector-heading'),
  resortMeta: mustEl<HTMLElement>('resort-meta'),
  resortNote: mustEl<HTMLElement>('resort-note'),
  verdictCard: mustEl<HTMLElement>('verdict-card'),
  verdictSymbol: mustEl<HTMLElement>('verdict-symbol'),
  verdictTitle: mustEl<HTMLElement>('verdict-title'),
  verdictSummary: mustEl<HTMLElement>('verdict-summary'),
  verdictWindow: mustEl<HTMLElement>('verdict-window'),
  verdictRec: mustEl<HTMLElement>('verdict-rec'),
  metricTemp: mustEl<HTMLElement>('metric-temp'),
  metricRh: mustEl<HTMLElement>('metric-rh'),
  metricWb: mustEl<HTMLElement>('metric-wb'),
  metricWind: mustEl<HTMLElement>('metric-wind'),
  observationNote: mustEl<HTMLElement>('observation-note'),
  windAdvisory: mustEl<HTMLElement>('wind-advisory'),
  dailyForecastList: mustEl<HTMLUListElement>('daily-forecast-list'),
  nearbySection: mustEl<HTMLElement>('nearby-section'),
  nearbyChips: mustEl<HTMLElement>('nearby-chips'),
  referenceCaption: mustEl<HTMLElement>('reference-caption'),
  referenceTbody: mustEl<HTMLElement>('reference-tbody'),
  liveAnnouncer: mustEl<HTMLElement>('live-announcer'),
};

const initialResort = resolveInitialResort(
  new URLSearchParams(window.location.search).get('resort'),
  readStorage(STORAGE_KEYS.resortId),
  DEFAULT_RESORT_ID,
);
const initialResortId = initialResort.resortId;
const initialPackId = getPackIdForResort(initialResortId) ?? 'us';
const savedUnits = readStorage(STORAGE_KEYS.units);
const savedTheme = readStorage(STORAGE_KEYS.theme);
const savedBand = readStorage(STORAGE_KEYS.band);
const savedForecast = readStorage(STORAGE_KEYS.showForecast);

const state: AppState = {
  packId: getPacks().length > 1 ? initialPackId : 'all',
  region: 'all',
  resortId: initialResortId,
  units: savedUnits === 'metric' ? 'metric' : 'imperial',
  theme: savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'auto',
  band: resolveInitialBand(window.location.search, savedBand),
  showForecast: savedForecast !== 'false',
  sliderOffset: 0,
  weather: null,
  weatherLoading: false,
  weatherError: null,
  weatherErrorCanRetry: true,
  userCoords: null,
  nearest: [],
  hoverPoint: null,
  pinnedPoint: null,
  chartMode: 'line',
};

let activeAbortController: AbortController | null = null;
let fetchSequence = 0;

function getActiveResort(): Resort {
  return getResortById(state.resortId) ?? getAllResorts()[0];
}

function getActiveElevationMeters(): number {
  return getResortElevationMeters(getActiveResort(), state.band);
}

function announce(message: string): void {
  dom.liveAnnouncer.textContent = '';
  window.setTimeout(() => {
    dom.liveAnnouncer.textContent = message;
  }, 40);
}

function applyTheme(): void {
  if (state.theme === 'auto') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', state.theme);
  }
  dom.themeSelect.value = state.theme;
}

function syncUrlParams(): void {
  const nextUrl = buildShareUrl(window.location.href, state.resortId, state.band);
  window.history.replaceState({}, '', nextUrl);
}

function syncDocumentTitle(): void {
  document.title = formatDocumentTitle(getActiveResort());
}

function populatePackSelect(): void {
  const packs = getPacks();
  if (packs.length <= 1) {
    dom.packFilterWrap.hidden = true;
    dom.controlBar.classList.remove('has-pack-filter');
    return;
  }
  dom.packFilterWrap.hidden = false;
  dom.controlBar.classList.add('has-pack-filter');
  dom.packSelect.replaceChildren();

  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All Countries';
  dom.packSelect.appendChild(allOpt);

  for (const pack of packs) {
    const opt = document.createElement('option');
    opt.value = pack.packId;
    opt.textContent = pack.label;
    dom.packSelect.appendChild(opt);
  }
  dom.packSelect.value = state.packId;
}

function populateRegionSelect(): void {
  const subregions = getSubregions(state.packId);
  dom.regionSelect.replaceChildren();

  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = getPacks().length > 1 && state.packId === 'all' ? 'All Regions' : 'All US Regions';
  dom.regionSelect.appendChild(allOpt);

  for (const subregion of subregions) {
    const opt = document.createElement('option');
    opt.value = subregion;
    opt.textContent = subregion;
    dom.regionSelect.appendChild(opt);
  }

  if (state.region !== 'all' && !subregions.includes(state.region)) {
    state.region = 'all';
  }
  dom.regionSelect.value = state.region;
}

function populateResortSelect(): void {
  const resorts = getAllResorts(state.packId).filter(
    (r) => state.region === 'all' || r.subregion === state.region,
  );

  // Group by subregion
  const groups = new Map<string, Resort[]>();
  for (const resort of resorts) {
    const list = groups.get(resort.subregion) ?? [];
    list.push(resort);
    groups.set(resort.subregion, list);
  }

  dom.resortSelect.replaceChildren();
  for (const [subregion, groupResorts] of groups) {
    const optgroup = document.createElement('optgroup');
    optgroup.label = subregion;
    const sorted = [...groupResorts].sort((a, b) => a.name.localeCompare(b.name));
    for (const r of sorted) {
      const opt = document.createElement('option');
      opt.value = r.id;
      opt.textContent = `${r.name} (${r.stateOrRegion})`;
      optgroup.appendChild(opt);
    }
    dom.resortSelect.appendChild(optgroup);
  }

  if (!resorts.some((r) => r.id === state.resortId) && resorts.length > 0) {
    state.resortId = resorts[0].id;
  }
  dom.resortSelect.value = state.resortId;
}

const coarsePointerQuery =
  typeof window.matchMedia === 'function' ? window.matchMedia('(pointer: coarse)') : null;

function isTouchDevice(): boolean {
  return Boolean(coarsePointerQuery?.matches);
}

function syncPointerCopy(): void {
  dom.chartCaption.textContent = getChartCaptionText(isTouchDevice());
  renderProbeBar();
}

function renderLegendUnits(): void {
  const legend = document.querySelector('.legend-strip');
  if (!legend) return;

  const items: Array<{ zoneClass: string; text: string }> =
    state.units === 'imperial'
      ? [
          { zoneClass: 'zone-optimal', text: '✦ Optimal ≤20°F wet-bulb' },
          { zoneClass: 'zone-good', text: '● Good 20–25°F' },
          { zoneClass: 'zone-marginal', text: '▲ Marginal 25–28°F' },
          { zoneClass: 'zone-too-warm', text: '✕ Too Warm >28°F' },
        ]
      : [
          { zoneClass: 'zone-optimal', text: '✦ Optimal ≤−6.7°C wet-bulb' },
          { zoneClass: 'zone-good', text: '● Good −6.7 to −3.9°C' },
          { zoneClass: 'zone-marginal', text: '▲ Marginal −3.9 to −2.2°C' },
          { zoneClass: 'zone-too-warm', text: '✕ Too Warm >−2.2°C' },
        ];

  const nodes = items.map(({ zoneClass, text }) => {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const swatch = document.createElement('span');
    swatch.className = `legend-swatch ${zoneClass}`;
    swatch.setAttribute('aria-hidden', 'true');
    item.append(swatch, document.createTextNode(text));
    return item;
  });

  legend.replaceChildren(...nodes);
}

function renderProbeBar(): void {
  const point = state.hoverPoint ?? state.pinnedPoint;
  if (!point) {
    dom.probeText.textContent =
      state.chartMode === 'line'
        ? 'Move over the line chart to inspect hourly wet-bulb conditions, or click to jump to that hour.'
        : getProbeHintText(isTouchDevice());
    dom.clearPinBtn.hidden = true;
    return;
  }

  const elevM = getActiveElevationMeters();
  const wbC = computeWetBulbC(point.tempC, point.rh, elevM);
  const zone = classifySnowmaking(wbC);
  const prefix = state.hoverPoint ? 'Cursor' : 'Pinned what-if';

  const prefixEl = document.createElement('strong');
  prefixEl.textContent = `${prefix}:`;

  const wbEl = document.createElement('strong');
  wbEl.textContent = `${formatTemp(wbC, state.units, 1)} wet-bulb`;

  dom.probeText.replaceChildren(
    prefixEl,
    document.createTextNode(
      ` ${formatTemp(point.tempC, state.units, 1)} air · ${Math.round(point.rh)}% RH → `,
    ),
    wbEl,
    document.createTextNode(` (${zone.symbol} ${zone.shortLabel})`),
  );
  dom.clearPinBtn.hidden = !state.pinnedPoint;
}

/**
 * Find the maximum dry-bulb temperature (°C) whose wet-bulb at (rhPercent, elevM)
 * stays at or below targetWetBulbC using bisection.
 */
function maxDryBulbForThreshold(
  rhPercent: number,
  targetWetBulbC: number,
  elevationMeters: number,
): number {
  let lo = targetWetBulbC;
  let hi = targetWetBulbC + 30;
  for (let i = 0; i < 36; i++) {
    const mid = (lo + hi) * 0.5;
    if (computeWetBulbC(mid, rhPercent, elevationMeters) <= targetWetBulbC) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function renderReferenceTable(): void {
  const elevM = getActiveElevationMeters();
  const resort = getActiveResort();
  const bandLabel = state.band.charAt(0).toUpperCase() + state.band.slice(1);

  dom.referenceCaption.textContent = `Maximum air temperature for each snowmaking wet-bulb zone at ${resort.name} ${bandLabel.toLowerCase()} elevation (${formatElevation(elevM, state.units)}).`;

  const ths = document.querySelectorAll('.reference-table thead th');
  if (ths.length === 4) {
    if (state.units === 'imperial') {
      ths[1].textContent = 'Optimal (≤ 20°F wet-bulb)';
      ths[2].textContent = 'Good (≤ 25°F wet-bulb)';
      ths[3].textContent = 'Marginal (≤ 28°F wet-bulb)';
    } else {
      ths[1].textContent = 'Optimal (≤ −6.7°C wet-bulb)';
      ths[2].textContent = 'Good (≤ −3.9°C wet-bulb)';
      ths[3].textContent = 'Marginal (≤ −2.2°C wet-bulb)';
    }
  }

  dom.referenceTbody.replaceChildren();
  for (const rh of [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]) {
    const tr = document.createElement('tr');
    const optC = maxDryBulbForThreshold(rh, ZONE_THRESHOLDS_C.optimalMaxC, elevM);
    const goodC = maxDryBulbForThreshold(rh, ZONE_THRESHOLDS_C.goodMaxC, elevM);
    const margC = maxDryBulbForThreshold(rh, ZONE_THRESHOLDS_C.marginalMaxC, elevM);

    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = `${rh}%`;
    tr.appendChild(th);

    for (const valC of [optC, goodC, margC]) {
      const td = document.createElement('td');
      td.textContent = formatTemp(valC, state.units, 1);
      tr.appendChild(td);
    }
    dom.referenceTbody.appendChild(tr);
  }
}

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  timeZone: 'UTC',
});
const shortDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function parseDateKeyUtc(dateKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  if (
    !Number.isFinite(date.getTime()) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function formatShortDate(dateKey: string): string {
  const parsed = parseDateKeyUtc(dateKey);
  return parsed ? shortDateFormatter.format(parsed) : dateKey;
}

function formatWeekday(dateKey: string): string {
  const parsed = parseDateKeyUtc(dateKey);
  return parsed ? weekdayFormatter.format(parsed) : '';
}

function formatHourClock(isoLocal: string): string {
  // Open-Meteo returns YYYY-MM-DDTHH:MM in resort's local timezone when timezone=auto
  const parts = isoLocal.split('T');
  if (parts.length < 2) return isoLocal;
  const [hStr, mStr] = parts[1].split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return isoLocal;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

function formatFullDateTime(isoLocal: string, isToday: boolean): string {
  const dateKey = isoLocal.slice(0, 10);
  const dayLabel = isToday ? 'Today' : formatWeekday(dateKey);
  return `${dayLabel}, ${formatShortDate(dateKey)} · ${formatHourClock(isoLocal)}`;
}

function getActivePoint(): ActiveWeatherPoint | null {
  if (!state.weather) return null;
  const { current, hourly } = state.weather;
  const maxOffset = Math.max(0, hourly.length - 1);
  const clampedOffset = Math.max(0, Math.min(state.sliderOffset, maxOffset));

  if (clampedOffset === 0 || hourly.length === 0) {
    return {
      isLive: true,
      tempC: current.tempC,
      rh: current.rh,
      wetBulbC: current.wetBulbC,
      windKmh: current.windKmh,
      weatherLabel: current.weatherLabel,
      assessment: current.assessment,
      time: current.observedTime,
      dateKey: current.observedTime.slice(0, 10),
      offsetHours: 0,
      timezone: current.timezone,
    };
  }

  const pt = hourly[clampedOffset];
  return {
    isLive: false,
    tempC: pt.tempC,
    rh: pt.rh,
    wetBulbC: pt.wetBulbC,
    windKmh: pt.windKmh,
    weatherLabel: pt.weatherLabel,
    assessment: pt.assessment,
    time: pt.time,
    dateKey: pt.dateKey,
    offsetHours: pt.offsetHours,
    timezone: current.timezone,
  };
}

function syncSliderCssVars(slider: HTMLInputElement): void {
  slider.style.setProperty('--attr-min', slider.min || '0');
  slider.style.setProperty('--attr-max', slider.max || '168');
  slider.style.setProperty('--control-value', slider.value || '0');
}

let lastTimelineButtonsKey = '';
let lastDailyButtonsKey = '';

const hourlyTimelineControl = new HourlyTimeline(dom.hourlyTimeline, {
  onSelectOffset(offset) {
    setSliderOffset(offset);
  },
});

const stackedBarChartControl = new StackedBarChart(dom.forecastBarChart, {
  onSelectDay(day) {
    const targetOffset = day.isToday ? 0 : day.bestHour.offsetHours;
    setSliderOffset(targetOffset);
  },
});

function renderTimeline(): void {
  const weather = state.weather;
  if (!weather || weather.hourly.length === 0) {
    dom.forecastSlider.disabled = true;
    dom.forecastSlider.value = '0';
    dom.forecastSlider.setAttribute('aria-valuetext', 'Loading forecast');
    syncSliderCssVars(dom.forecastSlider);
    dom.sliderReadout.textContent = state.weatherError ? 'Unavailable' : 'Loading…';
    dom.sliderReadout.classList.remove('is-forecast');
    dom.resetNowBtn.hidden = true;
    lastTimelineButtonsKey = '';
    dom.sliderDateTicks.replaceChildren();
    hourlyTimelineControl.update([], 0, state.units);
    stackedBarChartControl.update([], '');
    return;
  }

  const maxOffset = Math.max(0, weather.hourly.length - 1);
  state.sliderOffset = Math.max(0, Math.min(state.sliderOffset, maxOffset));
  hourlyTimelineControl.update(weather.hourly, state.sliderOffset, state.units);

  dom.forecastSlider.disabled = false;
  dom.forecastSlider.min = '0';
  dom.forecastSlider.max = String(maxOffset);
  dom.forecastSlider.value = String(state.sliderOffset);
  syncSliderCssVars(dom.forecastSlider);

  const active = getActivePoint();
  const todayKey = weather.hourly[0].dateKey;
  if (active && !active.isLive) {
    const label = `${formatFullDateTime(active.time, active.dateKey === todayKey)} (+${active.offsetHours}h)`;
    dom.sliderReadout.textContent = label;
    dom.sliderReadout.classList.add('is-forecast');
    dom.forecastSlider.setAttribute('aria-valuetext', label);
    dom.resetNowBtn.hidden = false;
  } else {
    dom.sliderReadout.textContent = 'Now (Model)';
    dom.sliderReadout.classList.remove('is-forecast');
    dom.forecastSlider.setAttribute('aria-valuetext', 'Now (Model)');
    dom.resetNowBtn.hidden = true;
  }

  const activeDateKey = active?.dateKey ?? todayKey;
  stackedBarChartControl.update(weather.daily, activeDateKey);

  const buttonsKey = `${weather.resortId}:${weather.band}:${weather.fetchedAtMs}:${state.units}`;
  if (
    buttonsKey === lastTimelineButtonsKey &&
    updatePressedInPlace(dom.sliderDateTicks, '.tick-btn', activeDateKey)
  ) {
    return;
  }

  const focusedDateKey = getFocusedDateKey(dom.sliderDateTicks, document.activeElement);
  lastTimelineButtonsKey = buttonsKey;
  const spans = computeTimelineDaySpans(weather.daily, maxOffset);
  dom.sliderDateTicks.replaceChildren();
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    const day = span.day;
    const isNarrowEdge = span.widthFraction < 0.08;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tick-btn';
    btn.dataset.dateKey = day.dateKey;
    if (isNarrowEdge && i === 0) btn.classList.add('tick-btn-edge-start');
    if (isNarrowEdge && i === spans.length - 1) btn.classList.add('tick-btn-edge-end');
    btn.style.setProperty('--day-span', (span.widthFraction * 100).toFixed(4));
    btn.setAttribute('aria-pressed', String(day.dateKey === activeDateKey));

    const targetOffset = day.isToday ? 0 : day.bestHour.offsetHours;
    btn.setAttribute(
      'aria-label',
      day.isToday
        ? `Jump to Now (${formatShortDate(day.dateKey)})`
        : `Jump to coldest window on ${formatWeekday(day.dateKey)}, ${formatShortDate(day.dateKey)} (${day.bestAssessment.shortLabel})`,
    );

    const dot = document.createElement('span');
    dot.className = `zone-dot zone-${day.bestAssessment.id}`;
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    if (isNarrowEdge) {
      text.textContent = day.isToday ? 'Now' : formatWeekday(day.dateKey);
    } else if (day.isToday) {
      text.textContent = 'Today';
    } else {
      const weekdaySpan = document.createElement('span');
      weekdaySpan.textContent = formatWeekday(day.dateKey);
      const dayNumSpan = document.createElement('span');
      dayNumSpan.className = 'tick-day-num';
      dayNumSpan.textContent = ` ${Number(day.dateKey.slice(8, 10))}`;
      text.appendChild(weekdaySpan);
      text.appendChild(dayNumSpan);
    }

    btn.appendChild(dot);
    btn.appendChild(text);
    btn.addEventListener('click', () => {
      setSliderOffset(targetOffset);
    });
    dom.sliderDateTicks.appendChild(btn);
  }
  restoreFocusedDateKey(dom.sliderDateTicks, '.tick-btn', focusedDateKey);
}

function renderDailyForecast(): void {
  const weather = state.weather;
  if (!weather || weather.daily.length === 0) {
    lastDailyButtonsKey = '';
    dom.dailyForecastList.replaceChildren();
    return;
  }

  const activeDateKey = getActivePoint()?.dateKey ?? weather.daily[0].dateKey;
  const buttonsKey = `${weather.resortId}:${weather.band}:${weather.fetchedAtMs}:${state.units}`;
  if (
    buttonsKey === lastDailyButtonsKey &&
    updatePressedInPlace(dom.dailyForecastList, '.daily-row', activeDateKey)
  ) {
    return;
  }

  const focusedDateKey = getFocusedDateKey(dom.dailyForecastList, document.activeElement);
  lastDailyButtonsKey = buttonsKey;
  dom.dailyForecastList.replaceChildren();
  const days = weather.daily.slice(0, 7);

  for (const day of days) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'daily-row';
    btn.dataset.dateKey = day.dateKey;
    btn.setAttribute('aria-pressed', String(day.dateKey === activeDateKey));

    const dateSpan = document.createElement('span');
    dateSpan.className = 'daily-row-date';
    dateSpan.textContent = day.isToday
      ? `Today · ${formatShortDate(day.dateKey)}`
      : `${formatWeekday(day.dateKey)} · ${formatShortDate(day.dateKey)}`;

    const rangeSpan = document.createElement('span');
    rangeSpan.className = 'daily-row-range';
    rangeSpan.textContent = `${formatTempShort(day.minWetBulbC, state.units)}–${formatTempShort(day.maxWetBulbC, state.units)} wet-bulb`;

    const badgeSpan = document.createElement('span');
    badgeSpan.className = `daily-row-badge zone-${day.bestAssessment.id}`;
    badgeSpan.textContent = `${day.bestAssessment.symbol} ${day.bestAssessment.shortLabel}`;

    const hoursSpan = document.createElement('span');
    hoursSpan.className = 'daily-row-hours';
    hoursSpan.textContent = day.isToday
      ? `${day.viableHours}/${day.totalHours}h left`
      : `${day.viableHours}/${day.totalHours}h viable`;

    btn.appendChild(dateSpan);
    btn.appendChild(rangeSpan);
    btn.appendChild(badgeSpan);
    btn.appendChild(hoursSpan);

    const targetOffset =
      day.isToday && day.bestHour.offsetHours === 0 ? 0 : day.bestHour.offsetHours;
    btn.addEventListener('click', () => {
      setSliderOffset(targetOffset);
      announce(
        `Showing ${dateSpan.textContent} coldest window around ${formatHourClock(day.bestHour.time)}: ${day.bestAssessment.label}.`,
      );
      const prefersReducedMotion = Boolean(
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
      );
      scrollIntoViewIfNeeded(dom.verdictCard, window.innerHeight, prefersReducedMotion);
    });

    li.appendChild(btn);
    dom.dailyForecastList.appendChild(li);
  }
  restoreFocusedDateKey(dom.dailyForecastList, '.daily-row', focusedDateKey);
}

function setSliderOffset(offset: number): void {
  const maxOffset = state.weather ? Math.max(0, state.weather.hourly.length - 1) : 0;
  state.sliderOffset = Math.max(0, Math.min(offset, maxOffset));
  renderTimeline();
  renderInspector();
  syncChart();
}

function renderNearbyChips(): void {
  if (state.nearest.length === 0) {
    dom.nearbySection.hidden = true;
    return;
  }
  dom.nearbySection.hidden = false;
  dom.nearbyChips.replaceChildren();

  for (const item of state.nearest) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip-btn';
    btn.setAttribute('aria-pressed', String(item.resort.id === state.resortId));
    btn.textContent = `${item.resort.name} · ${formatDistance(item.distanceKm, state.units)}`;
    btn.addEventListener('click', () => {
      selectResort(item.resort.id);
    });
    dom.nearbyChips.appendChild(btn);
  }
}

function renderInspector(): void {
  const resort = getActiveResort();
  const elevM = getActiveElevationMeters();
  const bandLabel = state.band.charAt(0).toUpperCase() + state.band.slice(1);

  dom.resortName.textContent = resort.name;
  const distEntry = state.nearest.find((n) => n.resort.id === resort.id);
  const distPart = distEntry ? ` · ${formatDistance(distEntry.distanceKm, state.units)} away` : '';
  dom.resortMeta.textContent = `${resort.stateOrRegion} · ${resort.subregion} · ${bandLabel} ${formatElevation(elevM, state.units)}${distPart}`;
  dom.resortNote.textContent = resort.notes ?? '';
  dom.resortNote.hidden = !resort.notes;

  dom.chartElevationNote.textContent = `Constant wet-bulb lines adjusted for ${resort.name} ${bandLabel.toLowerCase()} elevation (${formatElevation(elevM, state.units)}).`;

  dom.refreshBtn.classList.toggle('is-spinning', state.weatherLoading);
  dom.refreshBtn.disabled = state.weatherLoading;

  if (state.weatherError) {
    dom.weatherError.hidden = false;
    dom.weatherErrorText.textContent = state.weatherError;
    dom.retryBtn.hidden = !state.weatherErrorCanRetry;
  } else {
    dom.weatherError.hidden = true;
    dom.retryBtn.hidden = false;
  }

  const active = getActivePoint();
  const hasMatchingWeather =
    state.weather !== null &&
    state.weather.resortId === resort.id &&
    state.weather.band === state.band;
  if (!hasMatchingWeather || !state.weather || !active) {
    dom.verdictCard.className = 'verdict-card zone-loading';
    dom.verdictSymbol.textContent = '⋯';
    dom.verdictTitle.textContent = state.weatherError ? 'Weather unavailable' : 'Fetching weather…';
    dom.verdictSummary.textContent = state.weatherError
      ? state.weatherErrorCanRetry
        ? 'You can still explore the interactive chart or select Retry.'
        : 'You can still explore the interactive chart while waiting.'
      : `Loading current conditions for ${resort.name}.`;
    dom.verdictWindow.textContent = '';
    dom.verdictWindow.hidden = true;
    dom.verdictRec.textContent = '';
    dom.metricTemp.textContent = '—';
    dom.metricRh.textContent = '—';
    dom.metricWb.textContent = '—';
    dom.metricWind.textContent = '—';
    dom.observationNote.textContent = '—';
    dom.observationNote.classList.remove('is-forecast');
    dom.windAdvisory.hidden = true;
    dom.dailyForecastList.replaceChildren();
    return;
  }

  const a = active.assessment;
  dom.verdictCard.className = `verdict-card zone-${a.id}`;
  dom.verdictSymbol.textContent = a.symbol;
  dom.verdictTitle.textContent = a.label;
  dom.verdictSummary.textContent = a.summary;

  const todayKey = state.weather.hourly[0]?.dateKey ?? active.dateKey;
  if (active.isLive) {
    dom.verdictWindow.textContent = state.weather.summary.windowDescription;
    dom.verdictWindow.hidden = false;
  } else {
    const isViable = active.assessment.viable;
    const offset = active.offsetHours;
    const windowDuration = isViable ? getActiveWindowDuration(state.weather.hourly, offset) : null;
    const nextWin = !isViable ? findNextSnowmakingWindow(state.weather.hourly, offset) : null;
    dom.verdictWindow.textContent = formatSnowmakingWindowMessage(
      isViable,
      windowDuration,
      nextWin,
      todayKey,
      false,
    );
    dom.verdictWindow.hidden = false;
  }
  dom.verdictRec.textContent = a.recommendation;

  dom.metricTemp.textContent = formatTemp(active.tempC, state.units, 1);
  dom.metricRh.textContent = `${Math.round(active.rh)}%`;
  dom.metricWb.textContent = formatTemp(active.wetBulbC, state.units, 1);
  dom.metricWind.textContent = formatWind(active.windKmh, state.units);

  const tzLabel = active.timezone ? ` (${formatTimezoneShort(active.timezone)})` : '';
  const isStale = isWeatherStale(state.weather);
  const updatedStr = formatUpdatedTime(state.weather.fetchedAtMs);
  const freshnessPart = state.weatherError
    ? ` · Last updated ${formatDataAge(state.weather.fetchedAtMs)}`
    : updatedStr
      ? ` · Updated ${updatedStr}${isStale ? ' (stale)' : ''}`
      : '';
  if (active.isLive) {
    dom.observationNote.textContent = `${active.weatherLabel} · Model estimate for ${formatHourClock(active.time)}${tzLabel}${freshnessPart}`;
    dom.observationNote.classList.remove('is-forecast');
  } else {
    dom.observationNote.textContent = `Forecast · ${active.weatherLabel} · ${formatFullDateTime(active.time, active.dateKey === todayKey)} (+${active.offsetHours}h)${tzLabel}${freshnessPart}`;
    dom.observationNote.classList.add('is-forecast');
  }
  dom.observationNote.classList.toggle('is-stale', isStale);

  dom.windAdvisory.hidden = active.windKmh < HIGH_WIND_THRESHOLD_KMH;
  renderDailyForecast();
}

function syncWhatIfInputs(): void {
  const isImperial = state.units === 'imperial';
  dom.whatifTempLabel.textContent = isImperial ? 'Test Air Temp (°F)' : 'Test Air Temp (°C)';
  dom.whatifTemp.min = isImperial ? '-5' : '-20';
  dom.whatifTemp.max = isImperial ? '50' : '10';
  dom.whatifTemp.step = isImperial ? '1' : '0.5';

  const pt = state.pinnedPoint;
  if (pt) {
    const tempDisplay = isImperial ? cToF(pt.tempC) : pt.tempC;
    dom.whatifTemp.value = isImperial ? String(Math.round(tempDisplay)) : tempDisplay.toFixed(1);
    dom.whatifRh.value = String(Math.round(pt.rh));
  } else {
    const parsed = Number(dom.whatifTemp.value);
    const min = isImperial ? -5 : -20;
    const max = isImperial ? 50 : 10;
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      dom.whatifTemp.value = isImperial ? '25' : '-4';
    }
  }
}

function applyWhatIfPin(): void {
  const isImperial = state.units === 'imperial';
  const rawTemp = Number(dom.whatifTemp.value);
  const rawRh = Number(dom.whatifRh.value);
  const minTemp = isImperial ? -5 : -20;
  const maxTemp = isImperial ? 50 : 10;
  const clampedDisplayTemp = Number.isFinite(rawTemp)
    ? Math.max(minTemp, Math.min(maxTemp, rawTemp))
    : isImperial
      ? 25
      : -4;
  const clampedRh = Number.isFinite(rawRh) ? Math.max(0, Math.min(100, Math.round(rawRh))) : 50;

  dom.whatifTemp.value = isImperial
    ? String(Math.round(clampedDisplayTemp))
    : clampedDisplayTemp.toFixed(1);
  dom.whatifRh.value = String(clampedRh);

  const pt: ChartPoint = {
    tempC: isImperial ? fToC(clampedDisplayTemp) : clampedDisplayTemp,
    rh: clampedRh,
  };
  state.pinnedPoint = pt;
  renderProbeBar();
  syncChart();

  const wbC = computeWetBulbC(pt.tempC, pt.rh, getActiveElevationMeters());
  const z = classifySnowmaking(wbC);
  announce(
    `Pinned test point: ${formatTemp(pt.tempC, state.units, 1)}, ${Math.round(pt.rh)}% humidity, wet-bulb ${formatTemp(wbC, state.units, 1)}, ${z.label}.`,
  );
}

const lineChartMount = document.createElement('div');
lineChartMount.className = 'chart-mount-line';

const psychrometricMount = document.createElement('div');
psychrometricMount.className = 'chart-mount-psychrometric';

dom.chartMount.replaceChildren(lineChartMount);

const lineChart = new WetBulbLineChart(
  lineChartMount,
  {
    units: state.units,
    elevationMeters: getActiveElevationMeters(),
    resortLabel: getActiveResort().name,
    hourly: [],
    activeOffsetHours: 0,
    hoverOffsetHours: null,
  },
  {
    onHover(pt) {
      if (pt) {
        state.hoverPoint = { tempC: pt.tempC, rh: pt.rh };
        const todayKey = state.weather?.hourly[0]?.dateKey ?? '';
        dom.probeText.textContent = `${formatFullDateTime(pt.time, pt.dateKey === todayKey)} (+${pt.offsetHours}h): ${formatTemp(pt.wetBulbC, state.units, 1)} wet-bulb (${pt.assessment.label}) · ${formatTemp(pt.tempC, state.units, 1)} air · ${Math.round(pt.rh)}% humidity`;
      } else {
        state.hoverPoint = null;
        renderProbeBar();
      }
    },
    onSelectOffset(offset) {
      setSliderOffset(offset);
    },
  },
);

const chart = new SnowmakingChart(
  psychrometricMount,
  {
    units: state.units,
    elevationMeters: getActiveElevationMeters(),
    resortLabel: getActiveResort().name,
    current: null,
    hourly: [],
    showForecast: state.showForecast,
    activeOffsetHours: 0,
    pinned: null,
    hover: null,
  },
  {
    onHover(pt) {
      state.hoverPoint = pt;
      renderProbeBar();
    },
    onPin(pt) {
      state.pinnedPoint = pt;
      syncWhatIfInputs();
      renderProbeBar();
      const wbC = computeWetBulbC(pt.tempC, pt.rh, getActiveElevationMeters());
      const z = classifySnowmaking(wbC);
      announce(
        `Pinned test point: ${formatTemp(pt.tempC, state.units, 1)}, ${Math.round(pt.rh)}% humidity, wet-bulb ${formatTemp(wbC, state.units, 1)}, ${z.label}.`,
      );
    },
    onClearPin() {
      state.pinnedPoint = null;
      renderProbeBar();
      announce('Cleared pinned test point.');
    },
  },
);

function syncChart(): void {
  const resort = getActiveResort();
  const active = getActivePoint();
  const isLineMode = state.chartMode === 'line';

  if (isLineMode) {
    if (dom.chartMount.firstChild !== lineChartMount) {
      dom.chartMount.replaceChildren(lineChartMount);
    }
    dom.whatifControls.hidden = true;
    lineChart.update({
      units: state.units,
      elevationMeters: getActiveElevationMeters(),
      resortLabel: resort.name,
      hourly: state.weather ? state.weather.hourly : [],
      activeOffsetHours: state.sliderOffset,
      hoverOffsetHours: null,
    });
  } else {
    if (dom.chartMount.firstChild !== psychrometricMount) {
      dom.chartMount.replaceChildren(psychrometricMount);
    }
    dom.whatifControls.hidden = false;
    const forecastWindow = state.weather
      ? state.weather.hourly.slice(state.sliderOffset, state.sliderOffset + 73)
      : [];

    chart.update({
      units: state.units,
      elevationMeters: getActiveElevationMeters(),
      resortLabel: resort.name,
      current: active ? { tempC: active.tempC, rh: active.rh } : null,
      hourly: forecastWindow,
      showForecast: state.showForecast,
      activeOffsetHours: active ? active.offsetHours : 0,
      pinned: state.pinnedPoint,
    });
  }
}

async function loadWeather(forceRefresh = false): Promise<void> {
  const resort = getActiveResort();
  const band = state.band;
  const mySeq = ++fetchSequence;

  if (activeAbortController) {
    activeAbortController.abort();
  }
  const controller = new AbortController();
  activeAbortController = controller;

  const isSameTarget =
    state.weather !== null && state.weather.resortId === resort.id && state.weather.band === band;
  if (!isSameTarget) {
    state.weather = null;
    state.sliderOffset = 0;
  }

  state.weatherLoading = true;
  state.weatherError = null;
  state.weatherErrorCanRetry = true;
  dom.refreshBtn.classList.add('is-spinning');
  renderTimeline();
  renderInspector();

  try {
    const weather = await fetchResortWeather(resort, band, {
      signal: controller.signal,
      forceRefresh,
    });
    if (mySeq !== fetchSequence) return;

    state.weather = weather;
    state.sliderOffset = Math.max(
      0,
      Math.min(state.sliderOffset, Math.max(0, weather.hourly.length - 1)),
    );
    state.weatherLoading = false;
    state.weatherError = null;
    state.weatherErrorCanRetry = true;
    renderTimeline();
    renderInspector();
    syncChart();

    announce(
      `Loaded ${resort.name}: ${weather.current.assessment.label}, air ${formatTemp(weather.current.tempC, state.units, 1)}, humidity ${Math.round(weather.current.rh)}%, wet-bulb ${formatTemp(weather.current.wetBulbC, state.units, 1)}.`,
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    if (mySeq !== fetchSequence) return;

    const described = describeWeatherError(err);
    state.weatherLoading = false;
    state.weatherErrorCanRetry = described.showRetry;
    if (isSameTarget && state.weather) {
      state.weatherError = `Couldn't refresh weather. ${described.message} Showing forecast from ${formatDataAge(state.weather.fetchedAtMs)}.`;
    } else {
      state.weather = null;
      state.sliderOffset = 0;
      state.weatherError = described.message;
    }
    renderTimeline();
    renderInspector();
    syncChart();
  } finally {
    if (mySeq === fetchSequence) {
      dom.refreshBtn.classList.remove('is-spinning');
    }
  }
}

function selectResort(resortId: string): void {
  const resort = getResortById(resortId);
  if (!resort) return;

  state.resortId = resort.id;
  dom.resortLinkFeedback.hidden = true;
  dom.resortLinkFeedback.textContent = '';
  dom.resortSelect.removeAttribute('aria-describedby');
  state.sliderOffset = 0;
  writeStorage(STORAGE_KEYS.resortId, resort.id);
  syncUrlParams();
  syncDocumentTitle();

  // Ensure dropdowns reflect the selected resort
  const resortPack = getPackIdForResort(resort.id);
  if (getPacks().length > 1 && state.packId !== 'all' && resortPack && state.packId !== resortPack) {
    state.packId = resortPack;
    populateRegionSelect();
  }
  if (state.region !== 'all' && state.region !== resort.subregion) {
    state.region = 'all';
    dom.regionSelect.value = 'all';
  }
  populateResortSelect();
  renderNearbyChips();
  renderReferenceTable();
  void loadWeather();
}

function setFeedback(message: string, isError = false): void {
  if (!message) {
    dom.locationFeedback.hidden = true;
    dom.locationFeedback.textContent = '';
    dom.locationFeedback.classList.remove('is-error');
    return;
  }
  dom.locationFeedback.hidden = false;
  dom.locationFeedback.textContent = message;
  dom.locationFeedback.classList.toggle('is-error', isError);
}

function handleLocate(): void {
  if (!('geolocation' in navigator)) {
    setFeedback(
      'Location access is not supported in this browser. Pick a resort from the dropdown instead.',
      true,
    );
    return;
  }

  dom.locateBtn.disabled = true;
  dom.locateBtnLabel.textContent = 'Locating…';
  setFeedback('Finding the nearest ski resort to your location…');

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      dom.locateBtn.disabled = false;
      dom.locateBtnLabel.textContent = 'Use My Location';

      const { latitude, longitude } = pos.coords;
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
      ) {
        setFeedback('Received invalid coordinates from your device. Select a resort manually.', true);
        return;
      }
      state.userCoords = { lat: latitude, lon: longitude };
      const nearest = findNearestResorts(latitude, longitude, 5, state.packId);
      state.nearest = nearest;

      if (nearest.length === 0) {
        setFeedback('No resorts found in the selected pack.', true);
        return;
      }

      const closest = nearest[0];
      setFeedback(
        `Nearest resort: ${closest.resort.name} (${closest.resort.stateOrRegion}), ${formatDistance(closest.distanceKm, state.units)} from your location.`,
      );
      selectResort(closest.resort.id);
    },
    (error) => {
      dom.locateBtn.disabled = false;
      dom.locateBtnLabel.textContent = 'Use My Location';

      let message = 'Could not determine your location. Choose a resort from the dropdown instead.';
      if (error.code === error.PERMISSION_DENIED) {
        message = 'Location permission was denied. Select a resort manually from the dropdown.';
      } else if (error.code === error.TIMEOUT) {
        message = 'Location request timed out. Try again or pick a resort from the dropdown.';
      } else if (error.code === error.POSITION_UNAVAILABLE) {
        message = 'Your device could not determine a location fix. Pick a resort from the dropdown.';
      }
      setFeedback(message, true);
    },
    {
      enableHighAccuracy: false,
      timeout: 10000,
      maximumAge: 300000,
    },
  );
}

// Event Wiring
dom.locateBtn.addEventListener('click', handleLocate);

dom.packSelect.addEventListener('change', () => {
  state.packId = dom.packSelect.value;
  state.region = 'all';
  populateRegionSelect();
  populateResortSelect();
  if (state.userCoords) {
    state.nearest = findNearestResorts(state.userCoords.lat, state.userCoords.lon, 5, state.packId);
    renderNearbyChips();
  }
  selectResort(dom.resortSelect.value);
});

dom.regionSelect.addEventListener('change', () => {
  state.region = dom.regionSelect.value;
  const previousId = state.resortId;
  populateResortSelect();
  if (state.resortId !== previousId) {
    selectResort(state.resortId);
  }
});

dom.resortSelect.addEventListener('change', () => {
  selectResort(dom.resortSelect.value);
});

const handleUnitChange = (units: UnitSystem) => {
  state.units = units;
  writeStorage(STORAGE_KEYS.units, units);
  syncWhatIfInputs();
  renderLegendUnits();
  renderProbeBar();
  renderNearbyChips();
  renderReferenceTable();
  renderTimeline();
  renderInspector();
  syncChart();
};

dom.unitsImperial.addEventListener('change', () => {
  if (dom.unitsImperial.checked) handleUnitChange('imperial');
});
dom.unitsMetric.addEventListener('change', () => {
  if (dom.unitsMetric.checked) handleUnitChange('metric');
});

dom.themeSelect.addEventListener('change', () => {
  const val = dom.themeSelect.value;
  if (val === 'light' || val === 'dark' || val === 'auto') {
    state.theme = val;
    writeStorage(STORAGE_KEYS.theme, val);
    applyTheme();
  }
});

const handleBandChange = (band: ElevationBand) => {
  state.band = band;
  writeStorage(STORAGE_KEYS.band, band);
  syncUrlParams();
  renderReferenceTable();
  renderProbeBar();
  void loadWeather();
};

dom.bandBase.addEventListener('change', () => {
  if (dom.bandBase.checked) handleBandChange('base');
});
dom.bandMid.addEventListener('change', () => {
  if (dom.bandMid.checked) handleBandChange('mid');
});
dom.bandSummit.addEventListener('change', () => {
  if (dom.bandSummit.checked) handleBandChange('summit');
});

dom.forecastToggle.addEventListener('change', () => {
  state.showForecast = dom.forecastToggle.checked;
  writeStorage(STORAGE_KEYS.showForecast, String(state.showForecast));
  syncChart();
});

dom.chartModeLine.addEventListener('change', () => {
  if (dom.chartModeLine.checked) {
    state.chartMode = 'line';
    renderProbeBar();
    syncChart();
  }
});

dom.chartModePsychrometric.addEventListener('change', () => {
  if (dom.chartModePsychrometric.checked) {
    state.chartMode = 'psychrometric';
    renderProbeBar();
    syncChart();
  }
});

dom.forecastSlider.addEventListener('input', () => {
  setSliderOffset(Number(dom.forecastSlider.value));
});

dom.resetNowBtn.addEventListener('click', () => {
  setSliderOffset(0);
  announce('Returned to current model estimate.');
});

dom.refreshBtn.addEventListener('click', () => {
  void loadWeather(true);
});

dom.retryBtn.addEventListener('click', () => {
  void loadWeather(true);
});

dom.clearPinBtn.addEventListener('click', () => {
  state.pinnedPoint = null;
  renderProbeBar();
  syncChart();
});

dom.whatifPinBtn.addEventListener('click', applyWhatIfPin);
const handleWhatIfKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    applyWhatIfPin();
  }
};
dom.whatifTemp.addEventListener('keydown', handleWhatIfKeydown);
dom.whatifRh.addEventListener('keydown', handleWhatIfKeydown);

function checkAndRefreshIfStale(): void {
  if (state.weatherLoading) return;
  if (!state.weather) {
    void loadWeather();
    return;
  }
  if (isWeatherStale(state.weather)) {
    void loadWeather(true);
  } else {
    renderInspector();
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkAndRefreshIfStale();
  }
});

window.addEventListener('focus', () => {
  checkAndRefreshIfStale();
});

window.setInterval(() => {
  if (document.visibilityState === 'visible') {
    checkAndRefreshIfStale();
  }
}, 60_000);

// Initial Bootstrap
function init(): void {
  applyTheme();
  dom.unitsImperial.checked = state.units === 'imperial';
  dom.unitsMetric.checked = state.units === 'metric';
  dom.bandBase.checked = state.band === 'base';
  dom.bandMid.checked = state.band === 'mid';
  dom.bandSummit.checked = state.band === 'summit';
  dom.forecastToggle.checked = state.showForecast;

  populatePackSelect();
  populateRegionSelect();
  populateResortSelect();
  if (initialResort.unknownLinkedResort) {
    // Keep the unresolved shared link until the visitor chooses a valid resort.
    dom.resortLinkFeedback.hidden = false;
    dom.resortLinkFeedback.textContent =
      `The resort in this link was not found. Showing ${getActiveResort().name} instead. Choose another resort from the dropdown.`;
    dom.resortSelect.setAttribute('aria-describedby', 'resort-link-feedback');
  } else {
    syncUrlParams();
  }
  syncDocumentTitle();
  syncWhatIfInputs();
  renderLegendUnits();
  syncPointerCopy();
  coarsePointerQuery?.addEventListener('change', syncPointerCopy);
  renderReferenceTable();
  setupAnchorNavigation();
  void initAnalytics();
  void loadWeather();
}

init();

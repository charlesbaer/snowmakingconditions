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
import { type ChartPoint, SnowmakingChart } from './components/SnowmakingChart';
import {
  type UnitSystem,
  ZONE_THRESHOLDS_C,
  classifySnowmaking,
  computeWetBulbC,
  formatDistance,
  formatElevation,
  formatTemp,
  formatWind,
} from './lib/psychrometrics';
import { type ResortWeather, fetchResortWeather } from './lib/weather';

type ThemePreference = 'auto' | 'light' | 'dark';

const DEFAULT_RESORT_ID = 'us-vt-killington';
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
  weather: ResortWeather | null;
  weatherLoading: boolean;
  weatherError: string | null;
  userCoords: { lat: number; lon: number } | null;
  nearest: NearestResortResult[];
  hoverPoint: ChartPoint | null;
  pinnedPoint: ChartPoint | null;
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
  refreshBtn: mustEl<HTMLButtonElement>('refresh-btn'),
  retryBtn: mustEl<HTMLButtonElement>('retry-btn'),
  weatherError: mustEl<HTMLElement>('weather-error'),
  weatherErrorText: mustEl<HTMLElement>('weather-error-text'),
  chartMount: mustEl<HTMLElement>('chart-mount'),
  chartElevationNote: mustEl<HTMLElement>('chart-elevation-note'),
  probeText: mustEl<HTMLElement>('probe-text'),
  clearPinBtn: mustEl<HTMLButtonElement>('clear-pin-btn'),
  resortName: mustEl<HTMLElement>('inspector-heading'),
  resortMeta: mustEl<HTMLElement>('resort-meta'),
  verdictCard: mustEl<HTMLElement>('verdict-card'),
  verdictSymbol: mustEl<HTMLElement>('verdict-symbol'),
  verdictTitle: mustEl<HTMLElement>('verdict-title'),
  verdictSummary: mustEl<HTMLElement>('verdict-summary'),
  verdictRec: mustEl<HTMLElement>('verdict-rec'),
  metricTemp: mustEl<HTMLElement>('metric-temp'),
  metricRh: mustEl<HTMLElement>('metric-rh'),
  metricWb: mustEl<HTMLElement>('metric-wb'),
  metricWind: mustEl<HTMLElement>('metric-wind'),
  observationNote: mustEl<HTMLElement>('observation-note'),
  windAdvisory: mustEl<HTMLElement>('wind-advisory'),
  windowStat: mustEl<HTMLElement>('window-stat'),
  windowDetail: mustEl<HTMLElement>('window-detail'),
  nearbySection: mustEl<HTMLElement>('nearby-section'),
  nearbyChips: mustEl<HTMLElement>('nearby-chips'),
  referenceCaption: mustEl<HTMLElement>('reference-caption'),
  referenceTbody: mustEl<HTMLElement>('reference-tbody'),
  liveAnnouncer: mustEl<HTMLElement>('live-announcer'),
};

function resolveInitialResortId(): string {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('resort');
  if (fromUrl && getResortById(fromUrl)) return fromUrl;

  const fromStorage = readStorage(STORAGE_KEYS.resortId);
  if (fromStorage && getResortById(fromStorage)) return fromStorage;

  const fallback = getResortById(DEFAULT_RESORT_ID) ?? getAllResorts()[0];
  return fallback.id;
}

const initialResortId = resolveInitialResortId();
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
  band: savedBand === 'base' || savedBand === 'summit' ? savedBand : 'mid',
  showForecast: savedForecast !== 'false',
  weather: null,
  weatherLoading: false,
  weatherError: null,
  userCoords: null,
  nearest: [],
  hoverPoint: null,
  pinnedPoint: null,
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

function syncUrlResortParam(): void {
  const url = new URL(window.location.href);
  url.searchParams.set('resort', state.resortId);
  window.history.replaceState({}, '', url.toString());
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
  dom.packSelect.innerHTML = '';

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
  dom.regionSelect.innerHTML = '';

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

  dom.resortSelect.innerHTML = '';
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

function renderLegendUnits(): void {
  const legend = document.querySelector('.legend-strip');
  if (!legend) return;
  if (state.units === 'imperial') {
    legend.innerHTML = `
      <span class="legend-item"><span class="legend-swatch zone-optimal" aria-hidden="true"></span>✦ Optimal ≤20°F wb</span>
      <span class="legend-item"><span class="legend-swatch zone-good" aria-hidden="true"></span>● Good 20–25°F</span>
      <span class="legend-item"><span class="legend-swatch zone-marginal" aria-hidden="true"></span>▲ Marginal 25–28°F</span>
      <span class="legend-item"><span class="legend-swatch zone-too-warm" aria-hidden="true"></span>✕ Too Warm &gt;28°F</span>
    `;
  } else {
    legend.innerHTML = `
      <span class="legend-item"><span class="legend-swatch zone-optimal" aria-hidden="true"></span>✦ Optimal ≤−6.7°C wb</span>
      <span class="legend-item"><span class="legend-swatch zone-good" aria-hidden="true"></span>● Good −6.7 to −3.9°C</span>
      <span class="legend-item"><span class="legend-swatch zone-marginal" aria-hidden="true"></span>▲ Marginal −3.9 to −2.2°C</span>
      <span class="legend-item"><span class="legend-swatch zone-too-warm" aria-hidden="true"></span>✕ Too Warm &gt;−2.2°C</span>
    `;
  }
}

function renderProbeBar(): void {
  const point = state.hoverPoint ?? state.pinnedPoint;
  if (!point) {
    dom.probeText.textContent =
      'Move over the chart to inspect wet-bulb temperature, or click to pin a what-if test point.';
    dom.clearPinBtn.hidden = true;
    return;
  }

  const elevM = getActiveElevationMeters();
  const wbC = computeWetBulbC(point.tempC, point.rh, elevM);
  const zone = classifySnowmaking(wbC);
  const prefix = state.hoverPoint ? 'Cursor' : 'Pinned what-if';

  dom.probeText.innerHTML = `<strong>${prefix}:</strong> ${formatTemp(point.tempC, state.units, 1)} air · ${Math.round(point.rh)}% RH → <strong>${formatTemp(wbC, state.units, 1)} wet-bulb</strong> (${zone.symbol} ${zone.shortLabel})`;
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
      ths[1].textContent = 'Optimal (≤ 20°F wb)';
      ths[2].textContent = 'Good (≤ 25°F wb)';
      ths[3].textContent = 'Marginal (≤ 28°F wb)';
    } else {
      ths[1].textContent = 'Optimal (≤ −6.7°C wb)';
      ths[2].textContent = 'Good (≤ −3.9°C wb)';
      ths[3].textContent = 'Marginal (≤ −2.2°C wb)';
    }
  }

  dom.referenceTbody.innerHTML = '';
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

function renderNearbyChips(): void {
  if (state.nearest.length === 0) {
    dom.nearbySection.hidden = true;
    return;
  }
  dom.nearbySection.hidden = false;
  dom.nearbyChips.innerHTML = '';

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

  dom.chartElevationNote.textContent = `Iso-wet-bulb contours adjusted for ${resort.name} ${bandLabel.toLowerCase()} elevation (${formatElevation(elevM, state.units)}).`;

  dom.refreshBtn.classList.toggle('is-spinning', state.weatherLoading);
  dom.refreshBtn.disabled = state.weatherLoading;

  if (state.weatherError) {
    dom.weatherError.hidden = false;
    dom.weatherErrorText.textContent = state.weatherError;
  } else {
    dom.weatherError.hidden = true;
  }

  if (state.weatherLoading || !state.weather) {
    dom.verdictCard.className = 'verdict-card zone-loading';
    dom.verdictSymbol.textContent = '⋯';
    dom.verdictTitle.textContent = state.weatherError ? 'Weather unavailable' : 'Fetching weather…';
    dom.verdictSummary.textContent = state.weatherError
      ? 'You can still explore the interactive chart or click Retry.'
      : `Loading current conditions for ${resort.name}.`;
    dom.verdictRec.textContent = '';
    dom.metricTemp.textContent = '—';
    dom.metricRh.textContent = '—';
    dom.metricWb.textContent = '—';
    dom.metricWind.textContent = '—';
    dom.observationNote.textContent = '—';
    dom.windAdvisory.hidden = true;
    dom.windowStat.textContent = '—';
    dom.windowDetail.textContent = '';
    return;
  }

  const { current, summary } = state.weather;
  const a = current.assessment;

  dom.verdictCard.className = `verdict-card zone-${a.id}`;
  dom.verdictSymbol.textContent = a.symbol;
  dom.verdictTitle.textContent = a.label;
  dom.verdictSummary.textContent = a.summary;
  dom.verdictRec.textContent = a.recommendation;

  dom.metricTemp.textContent = formatTemp(current.tempC, state.units, 1);
  dom.metricRh.textContent = `${Math.round(current.rh)}%`;
  dom.metricWb.textContent = formatTemp(current.wetBulbC, state.units, 1);
  dom.metricWind.textContent = formatWind(current.windKmh, state.units);

  const tzLabel = current.timezone ? ` (${current.timezone})` : '';
  dom.observationNote.textContent = `${current.weatherLabel} · Observed ${formatHourClock(current.observedTime)}${tzLabel}`;
  dom.windAdvisory.hidden = !summary.highWindAdvisory;

  if (summary.viableHoursCount === 0) {
    dom.windowStat.textContent = '0 of 24 hours viable';
    const bestPart = summary.bestHour
      ? `Lowest forecast wet-bulb: ${formatTemp(summary.bestHour.wetBulbC, state.units, 1)} around ${formatHourClock(summary.bestHour.time)}.`
      : '';
    dom.windowDetail.textContent = bestPart;
  } else {
    const optText =
      summary.optimalHoursCount > 0 ? ` (${summary.optimalHoursCount} optimal)` : '';
    dom.windowStat.textContent = `${summary.viableHoursCount} of 24 hours viable${optText}`;

    const parts: string[] = [];
    if (summary.nextWindowStart) {
      parts.push(
        `Next window opens around ${formatHourClock(summary.nextWindowStart.time)} (+${summary.nextWindowStart.offsetHours}h).`,
      );
    }
    if (summary.bestHour) {
      parts.push(
        `Coldest wet-bulb: ${formatTemp(summary.bestHour.wetBulbC, state.units, 1)} around ${formatHourClock(summary.bestHour.time)}.`,
      );
    }
    dom.windowDetail.textContent = parts.join(' ');
  }
}

const chart = new SnowmakingChart(
  dom.chartMount,
  {
    units: state.units,
    elevationMeters: getActiveElevationMeters(),
    resortLabel: getActiveResort().name,
    current: null,
    hourly: [],
    showForecast: state.showForecast,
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
      renderProbeBar();
      const wbC = computeWetBulbC(pt.tempC, pt.rh, getActiveElevationMeters());
      const z = classifySnowmaking(wbC);
      announce(
        `Pinned test point: ${formatTemp(pt.tempC, state.units, 1)}, ${Math.round(pt.rh)}% humidity, wet-bulb ${formatTemp(wbC, state.units, 1)}, ${z.label}.`,
      );
    },
  },
);

function syncChart(): void {
  const resort = getActiveResort();
  chart.update({
    units: state.units,
    elevationMeters: getActiveElevationMeters(),
    resortLabel: resort.name,
    current: state.weather
      ? { tempC: state.weather.current.tempC, rh: state.weather.current.rh }
      : null,
    hourly: state.weather ? state.weather.hourly : [],
    showForecast: state.showForecast,
    pinned: state.pinnedPoint,
  });
}

async function loadWeather(forceRefresh = false): Promise<void> {
  const resort = getActiveResort();
  const mySeq = ++fetchSequence;

  if (activeAbortController) {
    activeAbortController.abort();
  }
  const controller = new AbortController();
  activeAbortController = controller;

  state.weatherLoading = true;
  state.weatherError = null;
  renderInspector();

  try {
    const weather = await fetchResortWeather(resort, state.band, {
      signal: controller.signal,
      forceRefresh,
    });
    if (mySeq !== fetchSequence) return;

    state.weather = weather;
    state.weatherLoading = false;
    state.weatherError = null;
    renderInspector();
    syncChart();

    announce(
      `Loaded ${resort.name}: ${weather.current.assessment.label}, air ${formatTemp(weather.current.tempC, state.units, 1)}, humidity ${Math.round(weather.current.rh)}%, wet-bulb ${formatTemp(weather.current.wetBulbC, state.units, 1)}.`,
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return;
    if (mySeq !== fetchSequence) return;

    state.weather = null;
    state.weatherLoading = false;
    state.weatherError =
      err instanceof Error ? err.message : 'Unable to reach weather service right now.';
    renderInspector();
    syncChart();
  }
}

function selectResort(resortId: string): void {
  const resort = getResortById(resortId);
  if (!resort) return;

  state.resortId = resort.id;
  writeStorage(STORAGE_KEYS.resortId, resort.id);
  syncUrlResortParam();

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
  renderLegendUnits();
  renderProbeBar();
  renderNearbyChips();
  renderReferenceTable();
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
  syncUrlResortParam();
  renderLegendUnits();
  renderProbeBar();
  renderReferenceTable();
  void loadWeather();
}

init();

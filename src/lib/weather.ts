import {
  type ElevationBand,
  type Resort,
  getResortElevationMeters,
} from '../data/resorts';
import {
  type SnowmakingAssessment,
  SNOWMAKING_ZONES,
  classifySnowmaking,
  computeWetBulbC,
} from './psychrometrics';

export const HIGH_WIND_THRESHOLD_KMH = 40; // ~25 mph
export const DAILY_ZONE_MIN_HOURS = 3;

export const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_FORECAST_POINTS = 169; // 0..168 (Now through +7 days)

const MIN_VALID_TEMP_C = -90;
const MAX_VALID_TEMP_C = 65;
const MIN_VALID_RH = 0;
const MAX_VALID_RH = 100;
const MAX_VALID_WIND_KMH = 400;

const ISO_HOUR_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;
const TIMEZONE_RE = /^[A-Za-z0-9_/+.-]{1,64}$/;

export interface WeatherCurrent {
  tempC: number;
  rh: number;
  wetBulbC: number;
  windKmh: number;
  weatherCode: number;
  weatherLabel: string;
  assessment: SnowmakingAssessment;
  observedTime: string;
  timezone: string;
}

export interface WeatherHourlyPoint {
  time: string;
  dateKey: string;
  offsetHours: number;
  tempC: number;
  rh: number;
  wetBulbC: number;
  windKmh: number;
  weatherCode: number;
  weatherLabel: string;
  assessment: SnowmakingAssessment;
}

export interface DailySnowmakingForecast {
  dateKey: string;
  isToday: boolean;
  totalHours: number;
  viableHours: number;
  optimalHours: number;
  goodHours: number;
  marginalHours: number;
  tooWarmHours: number;
  minWetBulbC: number;
  maxWetBulbC: number;
  bestHour: WeatherHourlyPoint;
  firstOffsetHours: number;
  bestAssessment: SnowmakingAssessment;
}

export interface SnowmakingWindow {
  start: WeatherHourlyPoint;
  durationHours: number;
}

export interface WeatherSummary {
  viableHoursCount: number;
  optimalHoursCount: number;
  bestHour: WeatherHourlyPoint | null;
  nextWindowStart: WeatherHourlyPoint | null;
  nextWindow: SnowmakingWindow | null;
  currentWindowDuration: number | null;
  windowDescription: string;
  highWindAdvisory: boolean;
}

export interface ResortWeather {
  resortId: string;
  band: ElevationBand;
  elevationMeters: number;
  fetchedAtMs: number;
  current: WeatherCurrent;
  hourly: WeatherHourlyPoint[];
  daily: DailySnowmakingForecast[];
  summary: WeatherSummary;
}

const weatherCache = new Map<string, ResortWeather>();

const WMO_WEATHER_LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Dense drizzle',
  56: 'Light freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Light freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light rain showers',
  81: 'Rain showers',
  82: 'Heavy rain showers',
  85: 'Light snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function sanitizeWindKmh(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(MAX_VALID_WIND_KMH, value));
}

function sanitizeWeatherCode(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 99) {
    return -1;
  }
  return value;
}

function sanitizeTimezone(value: unknown): string {
  if (typeof value === 'string' && TIMEZONE_RE.test(value)) {
    return value;
  }
  return 'Local';
}

function pruneCache(nowMs: number): void {
  for (const [key, entry] of weatherCache) {
    if (nowMs - entry.fetchedAtMs >= CACHE_TTL_MS) {
      weatherCache.delete(key);
    }
  }
  while (weatherCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = weatherCache.keys().next().value;
    if (oldestKey === undefined) break;
    weatherCache.delete(oldestKey);
  }
}

export function getWeatherCodeLabel(code: number): string {
  return WMO_WEATHER_LABELS[code] ?? 'Mixed conditions';
}

export function clearWeatherCache(): void {
  weatherCache.clear();
}

export type WeatherErrorKind =
  | 'rate-limit'
  | 'timeout'
  | 'network'
  | 'server'
  | 'invalid-data'
  | 'unknown';

export class WeatherFetchError extends Error {
  public readonly kind: WeatherErrorKind;
  public readonly status?: number;

  constructor(message: string, kind: WeatherErrorKind, status?: number) {
    super(message);
    this.name = 'WeatherFetchError';
    this.kind = kind;
    this.status = status;
  }
}

export interface DescribedWeatherError {
  kind: WeatherErrorKind;
  message: string;
  showRetry: boolean;
}

export function describeWeatherError(error: unknown): DescribedWeatherError {
  if (error instanceof WeatherFetchError) {
    switch (error.kind) {
      case 'rate-limit':
        return {
          kind: 'rate-limit',
          message:
            'The weather service is temporarily limiting requests. Please wait a few minutes before refreshing.',
          showRetry: false,
        };
      case 'server':
        return {
          kind: 'server',
          message: 'The weather service is temporarily unavailable. Try refreshing again in a few moments.',
          showRetry: true,
        };
      case 'invalid-data':
        return {
          kind: 'invalid-data',
          message: 'The weather service returned unexpected data. Try refreshing in a moment.',
          showRetry: true,
        };
      case 'timeout':
        return {
          kind: 'timeout',
          message: 'The weather request timed out. Check your connection and try again.',
          showRetry: true,
        };
      case 'network':
        return {
          kind: 'network',
          message: 'Could not reach the weather service. Check your internet connection and try again.',
          showRetry: true,
        };
      default:
        return {
          kind: 'unknown',
          message: 'Could not load weather right now. Try refreshing in a moment.',
          showRetry: true,
        };
    }
  }

  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return {
      kind: 'timeout',
      message: 'The weather request timed out. Check your connection and try again.',
      showRetry: true,
    };
  }

  if (error instanceof TypeError) {
    return {
      kind: 'network',
      message: 'Could not reach the weather service. Check your internet connection and try again.',
      showRetry: true,
    };
  }

  return {
    kind: 'unknown',
    message: 'Could not load weather right now. Try refreshing in a moment.',
    showRetry: true,
  };
}

export function formatDataAge(fetchedAtMs: number, nowMs = Date.now()): string {
  const diffMs = Math.max(0, nowMs - fetchedAtMs);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins === 1) return '1 minute ago';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.floor(mins / 60);
  if (hours === 1) return '1 hour ago';
  return `${hours} hours ago`;
}

export function isWeatherStale(weather: ResortWeather, nowMs = Date.now()): boolean {
  return nowMs - weather.fetchedAtMs >= CACHE_TTL_MS;
}

export function formatUpdatedTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  if (!Number.isFinite(d.getTime())) return '';
  const h = d.getHours();
  const m = d.getMinutes();
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/**
 * Format an IANA timezone (e.g. "America/New_York") into a concise familiar label (e.g. "ET").
 */
export function formatTimezoneShort(
  ianaTimezone: string,
  referenceDate = new Date(),
): string {
  if (!ianaTimezone || ianaTimezone === 'Local') {
    return ianaTimezone || 'Local';
  }
  try {
    const genericParts = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaTimezone,
      timeZoneName: 'shortGeneric',
    }).formatToParts(referenceDate);
    const genericVal = genericParts.find((p) => p.type === 'timeZoneName')?.value;
    if (genericVal && genericVal.length <= 8) {
      return genericVal;
    }

    const shortParts = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaTimezone,
      timeZoneName: 'short',
    }).formatToParts(referenceDate);
    const shortVal = shortParts.find((p) => p.type === 'timeZoneName')?.value;
    if (shortVal) {
      return shortVal;
    }
  } catch {
    // Fall back safely to the raw label when Intl does not recognize the zone.
  }
  return ianaTimezone;
}

export function getProbeHintText(isTouch: boolean): string {
  return isTouch
    ? 'Tap the chart to inspect wet-bulb temperature and pin a what-if test point.'
    : 'Move over the chart to inspect wet-bulb temperature, or click to pin a what-if test point.';
}

export function getChartCaptionText(isTouch: boolean): string {
  return isTouch
    ? 'Solid lines show constant wet-bulb temperature adjusted for the active resort elevation. Scrub the 7-day slider or tap anywhere on the grid to test conditions.'
    : 'Solid lines show constant wet-bulb temperature adjusted for the active resort elevation. Scrub the 7-day slider or click anywhere on the grid to test conditions.';
}

/**
 * Require at least `minHours` (capped at the number of hours available in the day)
 * at or better than a snowmaking zone before awarding that day's badge.
 */
export function classifyDailyAssessment(
  points: WeatherHourlyPoint[],
  minHours = DAILY_ZONE_MIN_HOURS,
): SnowmakingAssessment {
  if (points.length === 0) {
    return SNOWMAKING_ZONES['too-warm'];
  }
  const required = Math.min(minHours, points.length);
  let atLeastOptimal = 0;
  let atLeastGood = 0;
  let atLeastMarginal = 0;

  for (const pt of points) {
    const id = pt.assessment.id;
    if (id === 'optimal') {
      atLeastOptimal += 1;
      atLeastGood += 1;
      atLeastMarginal += 1;
    } else if (id === 'good') {
      atLeastGood += 1;
      atLeastMarginal += 1;
    } else if (id === 'marginal') {
      atLeastMarginal += 1;
    }
  }

  if (atLeastOptimal >= required) return SNOWMAKING_ZONES.optimal;
  if (atLeastGood >= required) return SNOWMAKING_ZONES.good;
  if (atLeastMarginal >= required) return SNOWMAKING_ZONES.marginal;
  return SNOWMAKING_ZONES['too-warm'];
}

/**
 * Group an ordered hourly forecast timeline into calendar-day snowmaking summaries.
 * Assumes `hourly` starts at the current local hour (index 0 defines "Today").
 */
export function buildDailyForecasts(
  hourly: WeatherHourlyPoint[],
  maxDays = 7,
): DailySnowmakingForecast[] {
  if (hourly.length === 0 || maxDays <= 0) {
    return [];
  }

  const todayKey = hourly[0].dateKey;
  const groups = new Map<string, WeatherHourlyPoint[]>();

  for (const pt of hourly) {
    let bucket = groups.get(pt.dateKey);
    if (!bucket) {
      if (groups.size >= maxDays) {
        break;
      }
      bucket = [];
      groups.set(pt.dateKey, bucket);
    }
    bucket.push(pt);
  }

  const days: DailySnowmakingForecast[] = [];
  for (const [dateKey, points] of groups) {
    let viableHours = 0;
    let optimalHours = 0;
    let goodHours = 0;
    let marginalHours = 0;
    let tooWarmHours = 0;
    let minWetBulbC = points[0].wetBulbC;
    let maxWetBulbC = points[0].wetBulbC;
    let bestHour = points[0];

    for (const pt of points) {
      if (pt.assessment.viable) viableHours += 1;
      if (pt.assessment.id === 'optimal') {
        optimalHours += 1;
      } else if (pt.assessment.id === 'good') {
        goodHours += 1;
      } else if (pt.assessment.id === 'marginal') {
        marginalHours += 1;
      } else {
        tooWarmHours += 1;
      }

      if (pt.wetBulbC < minWetBulbC) {
        minWetBulbC = pt.wetBulbC;
        bestHour = pt;
      }
      if (pt.wetBulbC > maxWetBulbC) {
        maxWetBulbC = pt.wetBulbC;
      }
    }

    days.push({
      dateKey,
      isToday: dateKey === todayKey,
      totalHours: points.length,
      viableHours,
      optimalHours,
      goodHours,
      marginalHours,
      tooWarmHours,
      minWetBulbC,
      maxWetBulbC,
      bestHour,
      firstOffsetHours: points[0].offsetHours,
      bestAssessment: classifyDailyAssessment(points),
    });
  }

  return days;
}

export interface TimelineDaySpan {
  day: DailySnowmakingForecast;
  startFraction: number;
  endFraction: number;
  widthFraction: number;
}

/**
 * Compute proportional slider track fractions [0..1] for each calendar day so
 * every day button aligns directly beneath the slider offsets it represents.
 */
export function computeTimelineDaySpans(
  daily: DailySnowmakingForecast[],
  maxOffset: number,
): TimelineDaySpan[] {
  if (daily.length === 0) return [];
  if (maxOffset <= 0 || daily.length === 1) {
    return [{ day: daily[0], startFraction: 0, endFraction: 1, widthFraction: 1 }];
  }

  return daily.map((day, idx) => {
    const startFraction = idx === 0 ? 0 : Math.max(0, (day.firstOffsetHours - 0.5) / maxOffset);
    const endFraction =
      idx === daily.length - 1
        ? 1
        : Math.min(1, (daily[idx + 1].firstOffsetHours - 0.5) / maxOffset);
    return {
      day,
      startFraction,
      endFraction,
      widthFraction: Math.max(0, endFraction - startFraction),
    };
  });
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatWindowStart(isoLocal: string, todayKey?: string): string {
  const parts = isoLocal.split('T');
  if (parts.length < 2) return isoLocal;
  const dateKey = parts[0];
  const [hStr, mStr] = parts[1].split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return isoLocal;

  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const timeStr = m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;

  let dayLabel = '';
  if (todayKey && dateKey === todayKey) {
    dayLabel = 'Today';
  } else {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const utcDate = new Date(Date.UTC(year, month - 1, day, 12));
      dayLabel = WEEKDAY_NAMES[utcDate.getUTCDay()] ?? dateKey;
    } else {
      dayLabel = dateKey;
    }
  }
  return `${dayLabel} ${timeStr}`;
}

export function findNextSnowmakingWindow(
  hourly: WeatherHourlyPoint[],
  startIndex = 0,
): SnowmakingWindow | null {
  const startIdx = Math.max(0, startIndex);
  const firstViableIdx = hourly.findIndex(
    (pt, idx) => idx >= startIdx && pt.assessment.viable,
  );
  if (firstViableIdx === -1) {
    return null;
  }
  let durationHours = 0;
  while (
    firstViableIdx + durationHours < hourly.length &&
    hourly[firstViableIdx + durationHours].assessment.viable
  ) {
    durationHours++;
  }
  return {
    start: hourly[firstViableIdx],
    durationHours,
  };
}

export function getActiveWindowDuration(
  hourly: WeatherHourlyPoint[],
  startIndex = 0,
): number {
  const startIdx = Math.max(0, startIndex);
  if (startIdx >= hourly.length || !hourly[startIdx].assessment.viable) {
    return 0;
  }
  let durationHours = 0;
  while (
    startIdx + durationHours < hourly.length &&
    hourly[startIdx + durationHours].assessment.viable
  ) {
    durationHours++;
  }
  return durationHours;
}

export function formatSnowmakingWindowMessage(
  isViable: boolean,
  windowDuration: number | null,
  nextWindow: SnowmakingWindow | null,
  todayKey?: string,
  isLive = true,
): string {
  if (isViable) {
    const hours = windowDuration ?? 1;
    const hoursLabel = hours === 1 ? 'hour' : 'hours';
    return isLive
      ? `Current window: about ${hours} ${hoursLabel} remaining`
      : `Window lasts about ${hours} ${hoursLabel} from this time`;
  }

  if (nextWindow) {
    const hours = nextWindow.durationHours;
    const hoursLabel = hours === 1 ? 'hour' : 'hours';
    const startStr = formatWindowStart(nextWindow.start.time, todayKey);
    return `Next window: ${startStr}, about ${hours} ${hoursLabel}`;
  }

  return isLive
    ? 'No snowmaking window in the 7-day forecast.'
    : 'No snowmaking window in the remaining forecast.';
}

/**
 * Strictly validate and parse an untrusted Open-Meteo JSON response.
 */
export function parseOpenMeteoResponse(
  raw: unknown,
  resort: Resort,
  band: ElevationBand,
  fetchedAtMs = Date.now(),
): ResortWeather {
  if (!isRecord(raw)) {
    throw new Error('Weather response had an unexpected format.');
  }

  const currentRaw = raw.current;
  if (!isRecord(currentRaw)) {
    throw new Error('Weather response was missing current conditions.');
  }

  const currentTempC = currentRaw.temperature_2m;
  const currentRhRaw = currentRaw.relative_humidity_2m;
  const currentTime = currentRaw.time;

  if (!isFiniteInRange(currentTempC, MIN_VALID_TEMP_C, MAX_VALID_TEMP_C)) {
    throw new Error('Weather response contained an invalid temperature.');
  }
  if (!isFiniteInRange(currentRhRaw, MIN_VALID_RH, MAX_VALID_RH)) {
    throw new Error('Weather response contained an invalid humidity value.');
  }
  if (typeof currentTime !== 'string' || !ISO_HOUR_RE.test(currentTime)) {
    throw new Error('Weather response contained an invalid timestamp.');
  }

  const elevationMeters = getResortElevationMeters(resort, band);
  const currentRh = currentRhRaw;
  const currentWindKmh = sanitizeWindKmh(currentRaw.wind_speed_10m);
  const currentCode = sanitizeWeatherCode(currentRaw.weather_code);
  const currentWetBulbC = computeWetBulbC(currentTempC, currentRh, elevationMeters);
  const currentAssessment = classifySnowmaking(currentWetBulbC);
  const timezone = sanitizeTimezone(raw.timezone);

  const hourly: WeatherHourlyPoint[] = [];
  const hourlyRaw = raw.hourly;
  if (isRecord(hourlyRaw)) {
    const hourlyTimes = Array.isArray(hourlyRaw.time) ? hourlyRaw.time : [];
    const hourlyTemps = Array.isArray(hourlyRaw.temperature_2m) ? hourlyRaw.temperature_2m : [];
    const hourlyRhs = Array.isArray(hourlyRaw.relative_humidity_2m)
      ? hourlyRaw.relative_humidity_2m
      : [];
    const hourlyWinds = Array.isArray(hourlyRaw.wind_speed_10m) ? hourlyRaw.wind_speed_10m : [];
    const hourlyCodes = Array.isArray(hourlyRaw.weather_code) ? hourlyRaw.weather_code : [];

    const count = Math.min(hourlyTimes.length, hourlyTemps.length, hourlyRhs.length);

    // Anchor timeline at current local hour
    const currentHourPrefix = currentTime.slice(0, 13);
    let startIdx = hourlyTimes.findIndex(
      (t, idx) => idx < count && typeof t === 'string' && t.startsWith(currentHourPrefix),
    );
    if (startIdx < 0) {
      startIdx = hourlyTimes.findIndex(
        (t, idx) =>
          idx < count && typeof t === 'string' && ISO_HOUR_RE.test(t) && t >= currentTime,
      );
    }
    if (startIdx < 0) {
      startIdx = 0;
    }

    for (let i = startIdx; i < count && hourly.length < MAX_FORECAST_POINTS; i++) {
      const time = hourlyTimes[i];
      const tempC = hourlyTemps[i];
      const rh = hourlyRhs[i];
      if (
        typeof time !== 'string' ||
        !ISO_HOUR_RE.test(time) ||
        !isFiniteInRange(tempC, MIN_VALID_TEMP_C, MAX_VALID_TEMP_C) ||
        !isFiniteInRange(rh, MIN_VALID_RH, MAX_VALID_RH)
      ) {
        continue;
      }
      const wetBulbC = computeWetBulbC(tempC, rh, elevationMeters);
      const weatherCode = sanitizeWeatherCode(hourlyCodes[i]);

      hourly.push({
        time,
        dateKey: time.slice(0, 10),
        offsetHours: hourly.length,
        tempC,
        rh,
        wetBulbC,
        windKmh: sanitizeWindKmh(hourlyWinds[i]),
        weatherCode,
        weatherLabel: getWeatherCodeLabel(weatherCode),
        assessment: classifySnowmaking(wetBulbC),
      });
    }
  }

  const daily = buildDailyForecasts(hourly, 8);

  const first24 = hourly.slice(0, 24);
  const viableHoursCount = first24.filter((pt) => pt.assessment.viable).length;
  const optimalHoursCount = first24.filter((pt) => pt.assessment.id === 'optimal').length;
  let bestHour: WeatherHourlyPoint | null = null;
  for (const pt of first24) {
    if (!bestHour || pt.wetBulbC < bestHour.wetBulbC) {
      bestHour = pt;
    }
  }
  const isCurrentViable = currentAssessment.viable;
  const nextWindow = !isCurrentViable ? findNextSnowmakingWindow(hourly, 0) : null;
  const nextWindowStart = nextWindow ? nextWindow.start : null;
  const currentWindowDuration = isCurrentViable
    ? Math.max(1, getActiveWindowDuration(hourly, 0))
    : null;
  const todayKey = hourly[0]?.dateKey ?? currentTime.slice(0, 10);
  const windowDescription = formatSnowmakingWindowMessage(
    isCurrentViable,
    currentWindowDuration,
    nextWindow,
    todayKey,
    true,
  );

  return {
    resortId: resort.id,
    band,
    elevationMeters,
    fetchedAtMs,
    current: {
      tempC: currentTempC,
      rh: currentRh,
      wetBulbC: currentWetBulbC,
      windKmh: currentWindKmh,
      weatherCode: currentCode,
      weatherLabel: getWeatherCodeLabel(currentCode),
      assessment: currentAssessment,
      observedTime: currentTime,
      timezone,
    },
    hourly,
    daily,
    summary: {
      viableHoursCount,
      optimalHoursCount,
      bestHour,
      nextWindowStart,
      nextWindow,
      currentWindowDuration,
      windowDescription,
      highWindAdvisory: currentWindKmh >= HIGH_WIND_THRESHOLD_KMH,
    },
  };
}

export async function fetchResortWeather(
  resort: Resort,
  band: ElevationBand,
  options?: { signal?: AbortSignal; forceRefresh?: boolean },
): Promise<ResortWeather> {
  const nowMs = Date.now();
  const cacheKey = `${resort.id}:${band}`;
  const cached = weatherCache.get(cacheKey);
  if (!options?.forceRefresh && cached && nowMs - cached.fetchedAtMs < CACHE_TTL_MS) {
    return cached;
  }

  const elevationMeters = getResortElevationMeters(resort, band);
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', resort.lat.toFixed(4));
  url.searchParams.set('longitude', resort.lon.toFixed(4));
  url.searchParams.set('elevation', String(elevationMeters));
  url.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code',
  );
  url.searchParams.set('forecast_days', '8');
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('temperature_unit', 'celsius');
  url.searchParams.set('wind_speed_unit', 'kmh');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new DOMException('Weather request timed out.', 'TimeoutError'));
  }, FETCH_TIMEOUT_MS);

  const forwardAbort = () => controller.abort(options?.signal?.reason);
  if (options?.signal) {
    if (options.signal.aborted) {
      clearTimeout(timeoutId);
      throw options.signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const response = await fetch(url.toString(), {
      signal: controller.signal,
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) {
      const kind: WeatherErrorKind =
        response.status === 429 ? 'rate-limit' : response.status >= 500 ? 'server' : 'unknown';
      throw new WeatherFetchError(
        kind === 'rate-limit' ? 'Rate limit reached' : 'Weather service error',
        kind,
        response.status,
      );
    }

    const raw: unknown = await response.json();
    let result: ResortWeather;
    try {
      result = parseOpenMeteoResponse(raw, resort, band, Date.now());
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Weather response had an unexpected format.';
      throw new WeatherFetchError(message, 'invalid-data');
    }

    pruneCache(result.fetchedAtMs);
    weatherCache.set(cacheKey, result);
    return result;
  } finally {
    clearTimeout(timeoutId);
    options?.signal?.removeEventListener('abort', forwardAbort);
  }
}

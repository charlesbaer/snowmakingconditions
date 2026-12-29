import {
  type ElevationBand,
  type Resort,
  getResortElevationMeters,
} from '../data/resorts';
import {
  type SnowmakingAssessment,
  classifySnowmaking,
  computeWetBulbC,
} from './psychrometrics';

export const HIGH_WIND_THRESHOLD_KMH = 40; // ~25 mph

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
  minWetBulbC: number;
  maxWetBulbC: number;
  bestHour: WeatherHourlyPoint;
  firstOffsetHours: number;
  bestAssessment: SnowmakingAssessment;
}

export interface WeatherSummary {
  viableHoursCount: number;
  optimalHoursCount: number;
  bestHour: WeatherHourlyPoint | null;
  nextWindowStart: WeatherHourlyPoint | null;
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

interface OpenMeteoResponse {
  elevation?: number;
  timezone?: string;
  current?: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    wind_speed_10m: number;
    weather_code: number;
  };
  hourly?: {
    time: string[];
    temperature_2m: number[];
    relative_humidity_2m: number[];
    wind_speed_10m: number[];
    weather_code?: number[];
  };
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_FORECAST_POINTS = 169; // 0..168 (Now through +7 days)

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

export function getWeatherCodeLabel(code: number): string {
  return WMO_WEATHER_LABELS[code] ?? 'Mixed conditions';
}

export function clearWeatherCache(): void {
  weatherCache.clear();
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
    let minWetBulbC = points[0].wetBulbC;
    let maxWetBulbC = points[0].wetBulbC;
    let bestHour = points[0];

    for (const pt of points) {
      if (pt.assessment.viable) viableHours += 1;
      if (pt.assessment.id === 'optimal') optimalHours += 1;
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
      minWetBulbC,
      maxWetBulbC,
      bestHour,
      firstOffsetHours: points[0].offsetHours,
      bestAssessment: classifySnowmaking(minWetBulbC),
    });
  }

  return days;
}

export async function fetchResortWeather(
  resort: Resort,
  band: ElevationBand,
  options?: { signal?: AbortSignal; forceRefresh?: boolean },
): Promise<ResortWeather> {
  const cacheKey = `${resort.id}:${band}`;
  const cached = weatherCache.get(cacheKey);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAtMs < CACHE_TTL_MS
  ) {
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

  const response = await fetch(url.toString(), {
    signal: options?.signal,
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Weather service returned HTTP ${response.status}.`);
  }

  const data = (await response.json()) as OpenMeteoResponse;
  if (
    !data.current ||
    typeof data.current.temperature_2m !== 'number' ||
    typeof data.current.relative_humidity_2m !== 'number'
  ) {
    throw new Error('Weather response was missing current temperature or humidity.');
  }

  const currentTempC = data.current.temperature_2m;
  const currentRh = Math.max(0, Math.min(100, data.current.relative_humidity_2m));
  const currentWindKmh =
    typeof data.current.wind_speed_10m === 'number' ? data.current.wind_speed_10m : 0;
  const currentCode =
    typeof data.current.weather_code === 'number' ? data.current.weather_code : -1;
  const currentWetBulbC = computeWetBulbC(currentTempC, currentRh, elevationMeters);
  const currentAssessment = classifySnowmaking(currentWetBulbC);

  const hourlyTimes = data.hourly?.time ?? [];
  const hourlyTemps = data.hourly?.temperature_2m ?? [];
  const hourlyRhs = data.hourly?.relative_humidity_2m ?? [];
  const hourlyWinds = data.hourly?.wind_speed_10m ?? [];
  const hourlyCodes = data.hourly?.weather_code ?? [];
  const count = Math.min(
    hourlyTimes.length,
    hourlyTemps.length,
    hourlyRhs.length,
    hourlyWinds.length,
  );

  // Anchor the timeline at the current local hour from Open-Meteo
  const currentHourPrefix = data.current.time.slice(0, 13);
  let startIdx = hourlyTimes.findIndex((t, idx) => idx < count && t.startsWith(currentHourPrefix));
  if (startIdx < 0) {
    startIdx = hourlyTimes.findIndex((t, idx) => idx < count && t >= data.current!.time);
  }
  if (startIdx < 0) {
    startIdx = 0;
  }

  const hourly: WeatherHourlyPoint[] = [];
  for (let i = startIdx; i < count && hourly.length < MAX_FORECAST_POINTS; i++) {
    const tempC = hourlyTemps[i];
    const rhRaw = hourlyRhs[i];
    const windKmh = hourlyWinds[i];
    if (
      typeof tempC !== 'number' ||
      !Number.isFinite(tempC) ||
      typeof rhRaw !== 'number' ||
      !Number.isFinite(rhRaw)
    ) {
      continue;
    }
    const rh = Math.max(0, Math.min(100, rhRaw));
    const wetBulbC = computeWetBulbC(tempC, rh, elevationMeters);
    const time = hourlyTimes[i];
    const dateKey = time.slice(0, 10);
    const weatherCode =
      typeof hourlyCodes[i] === 'number' && Number.isFinite(hourlyCodes[i])
        ? hourlyCodes[i]
        : -1;

    hourly.push({
      time,
      dateKey,
      offsetHours: hourly.length,
      tempC,
      rh,
      wetBulbC,
      windKmh: typeof windKmh === 'number' && Number.isFinite(windKmh) ? windKmh : 0,
      weatherCode,
      weatherLabel: getWeatherCodeLabel(weatherCode),
      assessment: classifySnowmaking(wetBulbC),
    });
  }

  const daily = buildDailyForecasts(hourly, 7);

  // 24-hour near-term summary retained for reference/compatibility
  const first24 = hourly.slice(0, 24);
  const viableHoursCount = first24.filter((pt) => pt.assessment.viable).length;
  const optimalHoursCount = first24.filter((pt) => pt.assessment.id === 'optimal').length;
  let bestHour: WeatherHourlyPoint | null = null;
  for (const pt of first24) {
    if (!bestHour || pt.wetBulbC < bestHour.wetBulbC) {
      bestHour = pt;
    }
  }
  const nextWindowStart = !currentAssessment.viable
    ? first24.find((pt) => pt.assessment.viable) ?? null
    : null;

  const result: ResortWeather = {
    resortId: resort.id,
    band,
    elevationMeters,
    fetchedAtMs: Date.now(),
    current: {
      tempC: currentTempC,
      rh: currentRh,
      wetBulbC: currentWetBulbC,
      windKmh: currentWindKmh,
      weatherCode: currentCode,
      weatherLabel: getWeatherCodeLabel(currentCode),
      assessment: currentAssessment,
      observedTime: data.current.time,
      timezone: data.timezone ?? 'UTC',
    },
    hourly,
    daily,
    summary: {
      viableHoursCount,
      optimalHoursCount,
      bestHour,
      nextWindowStart,
      highWindAdvisory: currentWindKmh >= HIGH_WIND_THRESHOLD_KMH,
    },
  };

  weatherCache.set(cacheKey, result);
  return result;
}

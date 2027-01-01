import { describe, expect, it } from 'vitest';
import { classifySnowmaking, fToC } from '../psychrometrics';
import {
  CACHE_TTL_MS,
  type WeatherHourlyPoint,
  WeatherFetchError,
  buildDailyForecasts,
  classifyDailyAssessment,
  clearWeatherCache,
  computeTimelineDaySpans,
  describeWeatherError,
  fetchResortWeather,
  findNextSnowmakingWindow,
  formatDataAge,
  formatSnowmakingWindowMessage,
  formatTimezoneShort,
  formatUpdatedTime,
  formatWindowStart,
  getActiveWindowDuration,
  getChartCaptionText,
  getProbeHintText,
  isWeatherStale,
  parseOpenMeteoResponse,
} from '../weather';

function makePoint(
  dateKey: string,
  hour: number,
  offsetHours: number,
  wetBulbF: number,
): WeatherHourlyPoint {
  const wetBulbC = fToC(wetBulbF);
  const hh = String(hour).padStart(2, '0');
  return {
    time: `${dateKey}T${hh}:00`,
    dateKey,
    offsetHours,
    tempC: wetBulbC + 1,
    rh: 80,
    wetBulbC,
    windKmh: 12,
    weatherCode: 3,
    weatherLabel: 'Overcast',
    assessment: classifySnowmaking(wetBulbC),
  };
}

describe('buildDailyForecasts', () => {
  it('groups hourly data into partial Today plus full following days across year boundary', () => {
    const hourly: WeatherHourlyPoint[] = [];
    let offset = 0;

    // Partial Today (2026-12-30): 6 hours remaining (18:00..23:00)
    for (const [hour, wbF] of [
      [18, 30],
      [19, 29],
      [20, 27],
      [21, 25],
      [22, 23],
      [23, 21],
    ]) {
      hourly.push(makePoint('2026-12-30', hour, offset++, wbF));
    }

    // Full Day 2 (2026-12-31): 24 hours, coldest at 05:00 (17°F wb -> optimal)
    for (let h = 0; h < 24; h++) {
      const wbF = h === 5 ? 17 : h < 10 ? 19 : 26;
      hourly.push(makePoint('2026-12-31', h, offset++, wbF));
    }

    // Full Day 3 (2027-01-01): 24 hours, all too warm (33°F wb)
    for (let h = 0; h < 24; h++) {
      hourly.push(makePoint('2027-01-01', h, offset++, 33));
    }

    // Full Day 4 (2027-01-02): 24 hours, all marginal (27°F wb)
    for (let h = 0; h < 24; h++) {
      hourly.push(makePoint('2027-01-02', h, offset++, 27));
    }

    // Full Day 5 (2027-01-03): 24 hours, good (24°F wb)
    for (let h = 0; h < 24; h++) {
      hourly.push(makePoint('2027-01-03', h, offset++, 24));
    }

    // Full Day 6 (2027-01-04): should be excluded when maxDays = 5
    for (let h = 0; h < 24; h++) {
      hourly.push(makePoint('2027-01-04', h, offset++, 15));
    }

    const days5 = buildDailyForecasts(hourly, 5);
    expect(days5).toHaveLength(5);

    // Day 1: partial Today
    expect(days5[0].dateKey).toBe('2026-12-30');
    expect(days5[0].isToday).toBe(true);
    expect(days5[0].totalHours).toBe(6);
    expect(days5[0].viableHours).toBe(4); // 27, 25, 23, 21
    expect(days5[0].optimalHours).toBe(0);
    expect(days5[0].goodHours).toBe(3);
    expect(days5[0].marginalHours).toBe(1);
    expect(days5[0].tooWarmHours).toBe(2);
    expect(days5[0].bestHour.time).toBe('2026-12-30T23:00');
    expect(days5[0].bestAssessment.id).toBe('good');

    // Day 2: 2026-12-31
    expect(days5[1].dateKey).toBe('2026-12-31');
    expect(days5[1].isToday).toBe(false);
    expect(days5[1].totalHours).toBe(24);
    expect(days5[1].viableHours).toBe(24);
    expect(days5[1].optimalHours).toBe(10); // hours 0..9 (17°F and 19°F)
    expect(days5[1].goodHours).toBe(0);
    expect(days5[1].marginalHours).toBe(14);
    expect(days5[1].tooWarmHours).toBe(0);
    expect(days5[1].bestHour.time).toBe('2026-12-31T05:00');
    expect(days5[1].bestHour.offsetHours).toBe(11);
    expect(days5[1].bestAssessment.id).toBe('optimal');
    expect(days5[1].minWetBulbC).toBeCloseTo(fToC(17), 3);
    expect(days5[1].maxWetBulbC).toBeCloseTo(fToC(26), 3);

    // Day 3: year rollover to 2027-01-01
    expect(days5[2].dateKey).toBe('2027-01-01');
    expect(days5[2].viableHours).toBe(0);
    expect(days5[2].bestAssessment.id).toBe('too-warm');

    // Day 4 & 5
    expect(days5[3].dateKey).toBe('2027-01-02');
    expect(days5[3].bestAssessment.id).toBe('marginal');
    expect(days5[4].dateKey).toBe('2027-01-03');
    expect(days5[4].bestAssessment.id).toBe('good');

    // Default maxDays = 7 returns all 6 days present
    expect(buildDailyForecasts(hourly)).toHaveLength(6);
  });

  it('returns empty array for empty input or non-positive maxDays', () => {
    expect(buildDailyForecasts([])).toEqual([]);
    expect(buildDailyForecasts([makePoint('2026-12-30', 10, 0, 20)], 0)).toEqual([]);
  });
});

describe('classifyDailyAssessment', () => {
  const makeDay = (wetBulbsF: number[]): WeatherHourlyPoint[] =>
    wetBulbsF.map((wbF, idx) => makePoint('2026-12-31', idx, idx, wbF));

  it('falls back from optimal to good when only 1 optimal hour and 5 good hours occur', () => {
    const pts = makeDay([18, ...Array(5).fill(23), ...Array(18).fill(33)]);
    expect(classifyDailyAssessment(pts).id).toBe('good');
    expect(buildDailyForecasts(pts)[0].bestAssessment.id).toBe('good');
  });

  it('awards good cumulatively for 2 optimal hours plus 1 good hour', () => {
    const pts = makeDay([18, 19, 23, ...Array(21).fill(33)]);
    expect(classifyDailyAssessment(pts).id).toBe('good');
  });

  it('returns too-warm when only 2 marginal hours occur', () => {
    const pts = makeDay([27, 27, ...Array(22).fill(33)]);
    expect(classifyDailyAssessment(pts).id).toBe('too-warm');
  });

  it('returns too-warm when only 1 optimal hour occurs in a full day', () => {
    const pts = makeDay([18, ...Array(23).fill(33)]);
    expect(classifyDailyAssessment(pts).id).toBe('too-warm');
  });

  it('awards optimal when at least 3 optimal hours occur', () => {
    const pts = makeDay([18, 19, 20, ...Array(21).fill(33)]);
    expect(classifyDailyAssessment(pts).id).toBe('optimal');
  });

  it('caps required hours to remaining hours for late-night partial Today', () => {
    const pts = makeDay([18, 19]);
    expect(classifyDailyAssessment(pts).id).toBe('optimal');
  });
});

describe('parseOpenMeteoResponse', () => {
  const sampleResort = {
    id: 'us-vt-killington',
    name: 'Killington',
    stateOrRegion: 'VT',
    subregion: 'Northeast',
    lat: 43.6045,
    lon: -72.8201,
    elevationFt: { base: 1165, summit: 4241 },
  };

  it('rejects NaN, out-of-range temperatures, and malformed timestamps', () => {
    expect(() =>
      parseOpenMeteoResponse(
        {
          current: {
            time: '2026-12-29T01:00',
            temperature_2m: Number.NaN,
            relative_humidity_2m: 50,
          },
        },
        sampleResort,
        'mid',
      ),
    ).toThrow(/temperature/i);

    expect(() =>
      parseOpenMeteoResponse(
        {
          current: {
            time: '2026-12-29T01:00',
            temperature_2m: 999,
            relative_humidity_2m: 50,
          },
        },
        sampleResort,
        'mid',
      ),
    ).toThrow(/temperature/i);

    expect(() =>
      parseOpenMeteoResponse(
        {
          current: {
            time: 'not-a-timestamp',
            temperature_2m: -5,
            relative_humidity_2m: 50,
          },
        },
        sampleResort,
        'mid',
      ),
    ).toThrow(/timestamp/i);

    expect(() =>
      parseOpenMeteoResponse(
        {
          current: {
            time: '2026-12-29T01:00 trailing text',
            temperature_2m: -5,
            relative_humidity_2m: 50,
          },
        },
        sampleResort,
        'mid',
      ),
    ).toThrow(/timestamp/i);
  });

  it('skips hourly timestamps with trailing text and accepts optional seconds', () => {
    const parsed = parseOpenMeteoResponse(
      {
        current: {
          time: '2026-12-29T01:00:00',
          temperature_2m: -5,
          relative_humidity_2m: 70,
        },
        hourly: {
          time: [
            '2026-12-29T01:00',
            '2026-12-29T02:00 trailing text',
            '2026-12-29T03:00:00',
          ],
          temperature_2m: [-5, -4, -6],
          relative_humidity_2m: [70, 72, 68],
        },
      },
      sampleResort,
      'mid',
      1000,
    );

    expect(parsed.hourly.map((pt) => pt.time)).toEqual([
      '2026-12-29T01:00',
      '2026-12-29T03:00:00',
    ]);
  });

  it('sanitizes suspicious timezones, clamps wind, and skips malformed hourly entries', () => {
    const parsed = parseOpenMeteoResponse(
      {
        timezone: '<script>alert(1)</script>',
        current: {
          time: '2026-12-29T01:00',
          temperature_2m: -5,
          relative_humidity_2m: 70,
          wind_speed_10m: 9999,
          weather_code: 73,
        },
        hourly: {
          time: ['2026-12-29T01:00', 'bad-time', '2026-12-29T02:00', '2026-12-29T03:00'],
          temperature_2m: [-5, -4, Number.POSITIVE_INFINITY, -6],
          relative_humidity_2m: [70, 75, 80, 150],
          wind_speed_10m: [-10, 10, 10, 500],
          weather_code: [73, 0, 0, 999],
        },
      },
      sampleResort,
      'mid',
      1000,
    );

    expect(parsed.current.timezone).toBe('Local');
    expect(parsed.current.windKmh).toBe(400);
    expect(parsed.hourly).toHaveLength(1);
    expect(parsed.hourly[0].time).toBe('2026-12-29T01:00');
    expect(parsed.hourly[0].windKmh).toBe(0);
    expect(parsed.hourly[0].weatherCode).toBe(73);
  });

  it('determines whether weather data is stale based on CACHE_TTL_MS', () => {
    const parsed = parseOpenMeteoResponse(
      {
        current: {
          time: '2026-12-29T01:00',
          temperature_2m: -5,
          relative_humidity_2m: 70,
        },
      },
      sampleResort,
      'mid',
      1_000_000,
    );

    // 5 minutes later: fresh
    expect(isWeatherStale(parsed, 1_000_000 + 5 * 60 * 1000)).toBe(false);
    // Exactly at CACHE_TTL_MS (10 minutes later): stale
    expect(isWeatherStale(parsed, 1_000_000 + CACHE_TTL_MS)).toBe(true);
    // 5 hours later: stale
    expect(isWeatherStale(parsed, 1_000_000 + 5 * 3600 * 1000)).toBe(true);
  });

  it('formats last updated time into local 12-hour clock format', () => {
    const date = new Date(2026, 11, 29, 18, 5); // 6:05 PM local
    expect(formatUpdatedTime(date.getTime())).toBe('6:05 PM');
    const morning = new Date(2026, 11, 29, 9, 30); // 9:30 AM local
    expect(formatUpdatedTime(morning.getTime())).toBe('9:30 AM');
    expect(formatUpdatedTime(Number.NaN)).toBe('');
  });

  it('computes next window across full forecast (beyond 24 hours) when currently too warm', () => {
    // Current is 5°C (too warm) at 2026-12-29T12:00
    // Hours 0..27 are too warm (5°C)
    // Hours 28..36 (Wed 4 PM..Wed midnight, 9 hours) are -5°C (viable)
    const times: string[] = [];
    const temps: number[] = [];
    const rhs: number[] = [];
    const winds: number[] = [];
    const codes: number[] = [];

    for (let i = 0; i < 48; i++) {
      const day = i < 12 ? '29' : i < 36 ? '30' : '31';
      const hour = (12 + i) % 24;
      times.push(`2026-12-${day}T${String(hour).padStart(2, '0')}:00`);
      // Viable from i = 28 to 36 (9 hours)
      temps.push(i >= 28 && i <= 36 ? -5 : 5);
      rhs.push(80);
      winds.push(10);
      codes.push(1);
    }

    const parsed = parseOpenMeteoResponse(
      {
        current: {
          time: '2026-12-29T12:00',
          temperature_2m: 5,
          relative_humidity_2m: 80,
          wind_speed_10m: 10,
          weather_code: 1,
        },
        hourly: {
          time: times,
          temperature_2m: temps,
          relative_humidity_2m: rhs,
          wind_speed_10m: winds,
          weather_code: codes,
        },
      },
      sampleResort,
      'mid',
    );

    expect(parsed.current.assessment.viable).toBe(false);
    expect(parsed.summary.nextWindow).not.toBeNull();
    expect(parsed.summary.nextWindow?.durationHours).toBe(9);
    expect(parsed.summary.nextWindow?.start.time).toBe('2026-12-30T16:00');
    expect(parsed.summary.nextWindowStart?.time).toBe('2026-12-30T16:00');
    expect(parsed.summary.windowDescription).toBe('Next window: Wed 4 PM, about 9 hours');
  });

  it('shows how long conditions are expected to last when currently viable', () => {
    const times = ['2026-12-29T12:00', '2026-12-29T13:00', '2026-12-29T14:00', '2026-12-29T15:00'];
    const temps = [-6, -6, -6, 5]; // 3 hours viable, then too warm
    const rhs = [75, 75, 75, 75];

    const parsed = parseOpenMeteoResponse(
      {
        current: {
          time: '2026-12-29T12:00',
          temperature_2m: -6,
          relative_humidity_2m: 75,
          wind_speed_10m: 10,
          weather_code: 1,
        },
        hourly: {
          time: times,
          temperature_2m: temps,
          relative_humidity_2m: rhs,
          wind_speed_10m: [5, 5, 5, 5],
          weather_code: [1, 1, 1, 1],
        },
      },
      sampleResort,
      'mid',
    );

    expect(parsed.current.assessment.viable).toBe(true);
    expect(parsed.summary.currentWindowDuration).toBe(3);
    expect(parsed.summary.nextWindow).toBeNull();
    expect(parsed.summary.windowDescription).toBe('Current window: about 3 hours remaining');
  });

  it('reports no snowmaking window when entire forecast is too warm', () => {
    const times = ['2026-12-29T12:00', '2026-12-29T13:00'];
    const temps = [10, 10];
    const rhs = [60, 60];

    const parsed = parseOpenMeteoResponse(
      {
        current: {
          time: '2026-12-29T12:00',
          temperature_2m: 10,
          relative_humidity_2m: 60,
          wind_speed_10m: 10,
          weather_code: 1,
        },
        hourly: {
          time: times,
          temperature_2m: temps,
          relative_humidity_2m: rhs,
          wind_speed_10m: [5, 5],
          weather_code: [1, 1],
        },
      },
      sampleResort,
      'mid',
    );

    expect(parsed.current.assessment.viable).toBe(false);
    expect(parsed.summary.nextWindow).toBeNull();
    expect(parsed.summary.nextWindowStart).toBeNull();
    expect(parsed.summary.windowDescription).toBe('No snowmaking window in the 7-day forecast.');
  });
});

describe('Snowmaking Window Helpers', () => {
  it('findNextSnowmakingWindow identifies window start and consecutive length', () => {
    const pts: WeatherHourlyPoint[] = [
      makePoint('2026-12-30', 0, 0, 35), // too warm
      makePoint('2026-12-30', 1, 1, 35), // too warm
      makePoint('2026-12-30', 2, 2, 22), // viable (good)
      makePoint('2026-12-30', 3, 3, 20), // viable (optimal)
      makePoint('2026-12-30', 4, 4, 18), // viable (optimal)
      makePoint('2026-12-30', 5, 5, 32), // too warm
    ];

    const win = findNextSnowmakingWindow(pts, 0);
    expect(win).not.toBeNull();
    expect(win?.start.time).toBe('2026-12-30T02:00');
    expect(win?.durationHours).toBe(3);

    // Searching from after the window starts
    const winFrom3 = findNextSnowmakingWindow(pts, 3);
    expect(winFrom3?.start.time).toBe('2026-12-30T03:00');
    expect(winFrom3?.durationHours).toBe(2);

    // Searching past the window
    expect(findNextSnowmakingWindow(pts, 5)).toBeNull();
  });

  it('getActiveWindowDuration measures duration starting at index', () => {
    const pts: WeatherHourlyPoint[] = [
      makePoint('2026-12-30', 0, 0, 20),
      makePoint('2026-12-30', 1, 1, 20),
      makePoint('2026-12-30', 2, 2, 35),
    ];

    expect(getActiveWindowDuration(pts, 0)).toBe(2);
    expect(getActiveWindowDuration(pts, 1)).toBe(1);
    expect(getActiveWindowDuration(pts, 2)).toBe(0);
  });

  it('formatWindowStart formats today and future weekdays accurately', () => {
    expect(formatWindowStart('2026-12-29T04:00', '2026-12-29')).toBe('Today 4 AM');
    expect(formatWindowStart('2026-12-29T16:30', '2026-12-29')).toBe('Today 4:30 PM');
    expect(formatWindowStart('2026-12-30T04:00', '2026-12-29')).toBe('Wed 4 AM');
  });

  it('formatSnowmakingWindowMessage formats each case with correct singular/plural phrasing', () => {
    expect(formatSnowmakingWindowMessage(true, 1, null, '2026-12-29', true)).toBe(
      'Current window: about 1 hour remaining',
    );
    expect(formatSnowmakingWindowMessage(true, 9, null, '2026-12-29', true)).toBe(
      'Current window: about 9 hours remaining',
    );

    const nextWin = {
      start: makePoint('2026-12-30', 4, 16, 20),
      durationHours: 9,
    };
    expect(formatSnowmakingWindowMessage(false, null, nextWin, '2026-12-29', true)).toBe(
      'Next window: Wed 4 AM, about 9 hours',
    );

    expect(formatSnowmakingWindowMessage(false, null, null, '2026-12-29', true)).toBe(
      'No snowmaking window in the 7-day forecast.',
    );
  });
});

describe('computeTimelineDaySpans', () => {
  it('covers all 8 reachable calendar days and aligns every offset including +42h Thu 12 PM', () => {
    const startUtc = Date.UTC(2026, 11, 29, 18, 0, 0); // Tue Dec 29 18:00
    const times: string[] = [];
    const temps: number[] = [];
    const rhs: number[] = [];
    const winds: number[] = [];
    const codes: number[] = [];

    for (let i = 0; i <= 168; i++) {
      const iso = new Date(startUtc + i * 3600 * 1000).toISOString().slice(0, 16);
      times.push(iso);
      temps.push(-5);
      rhs.push(70);
      winds.push(10);
      codes.push(1);
    }

    const parsed = parseOpenMeteoResponse(
      {
        current: {
          time: times[0],
          temperature_2m: -5,
          relative_humidity_2m: 70,
          wind_speed_10m: 10,
          weather_code: 1,
        },
        hourly: {
          time: times,
          temperature_2m: temps,
          relative_humidity_2m: rhs,
          wind_speed_10m: winds,
          weather_code: codes,
        },
      },
      {
        id: 'us-pa-seven-springs',
        name: 'Seven Springs',
        stateOrRegion: 'PA',
        subregion: 'Mid-Atlantic & Southeast',
        lat: 40.0231,
        lon: -79.2977,
        elevationFt: { base: 2240, summit: 2994 },
      },
      'mid',
    );

    expect(parsed.daily).toHaveLength(8);
    expect(parsed.daily[0].dateKey).toBe('2026-12-29');
    expect(parsed.daily[7].dateKey).toBe('2027-01-05');

    const maxOffset = parsed.hourly.length - 1;
    expect(maxOffset).toBe(168);
    const spans = computeTimelineDaySpans(parsed.daily, maxOffset);
    expect(spans).toHaveLength(8);

    const totalWidth = spans.reduce((sum, s) => sum + s.widthFraction, 0);
    expect(totalWidth).toBeCloseTo(1.0, 6);

    // Every offset 0..168 must sit within its own calendar day's proportional span
    for (const pt of parsed.hourly) {
      const frac = pt.offsetHours / maxOffset;
      const matchingSpan = spans.find((s) => s.day.dateKey === pt.dateKey);
      expect(matchingSpan).toBeDefined();
      expect(frac).toBeGreaterThanOrEqual(matchingSpan!.startFraction - 1e-9);
      expect(frac).toBeLessThanOrEqual(matchingSpan!.endFraction + 1e-9);
    }

    // Offset +42 is 2026-12-31T12:00 (Thu 12 PM); verify it falls in Thu Dec 31, not Wed Dec 30
    expect(parsed.hourly[42].time).toBe('2026-12-31T12:00');
    const wedSpan = spans.find((s) => s.day.dateKey === '2026-12-30')!;
    const thuSpan = spans.find((s) => s.day.dateKey === '2026-12-31')!;
    expect(42 / 168).toBeGreaterThan(wedSpan.endFraction);
    expect(42 / 168).toBeGreaterThanOrEqual(thuSpan.startFraction);
    expect(42 / 168).toBeLessThanOrEqual(thuSpan.endFraction);
  });
});

describe('weather errors and data age', () => {
  it('formats plain-language errors without raw HTTP codes and hides retry on rate limit', () => {
    const rateLimit = describeWeatherError(new WeatherFetchError('Rate limit', 'rate-limit', 429));
    expect(rateLimit.kind).toBe('rate-limit');
    expect(rateLimit.showRetry).toBe(false);
    expect(rateLimit.message).not.toMatch(/HTTP|429/i);
    expect(rateLimit.message).toMatch(/wait a few minutes/i);

    const server = describeWeatherError(new WeatherFetchError('Server error', 'server', 503));
    expect(server.kind).toBe('server');
    expect(server.showRetry).toBe(true);
    expect(server.message).not.toMatch(/HTTP|503/i);

    const timeout = describeWeatherError(new DOMException('Timed out', 'TimeoutError'));
    expect(timeout.kind).toBe('timeout');
    expect(timeout.showRetry).toBe(true);

    const network = describeWeatherError(new TypeError('Failed to fetch'));
    expect(network.kind).toBe('network');
    expect(network.showRetry).toBe(true);

    const invalid = describeWeatherError(new WeatherFetchError('Bad JSON', 'invalid-data'));
    expect(invalid.kind).toBe('invalid-data');
    expect(invalid.showRetry).toBe(true);
  });

  it('rejects with WeatherFetchError rate-limit on HTTP 429 from fetchResortWeather', async () => {
    const originalFetch = globalThis.fetch;
    clearWeatherCache();
    globalThis.fetch = async () =>
      new Response('Too Many Requests', { status: 429, statusText: 'Too Many Requests' });
    try {
      await expect(
        fetchResortWeather(
          {
            id: 'us-pa-seven-springs',
            name: 'Seven Springs',
            stateOrRegion: 'PA',
            subregion: 'Mid-Atlantic & Southeast',
            lat: 40.0231,
            lon: -79.2977,
            elevationFt: { base: 2240, summit: 2994 },
          },
          'mid',
          { forceRefresh: true },
        ),
      ).rejects.toMatchObject({
        name: 'WeatherFetchError',
        kind: 'rate-limit',
        status: 429,
      });
    } finally {
      globalThis.fetch = originalFetch;
      clearWeatherCache();
    }
  });

  it('formats data age accurately across seconds, minutes, and hours', () => {
    const base = 1_000_000_000;
    expect(formatDataAge(base, base + 20_000)).toBe('just now');
    expect(formatDataAge(base, base + 60_000)).toBe('1 minute ago');
    expect(formatDataAge(base, base + 15 * 60_000)).toBe('15 minutes ago');
    expect(formatDataAge(base, base + 60 * 60_000)).toBe('1 hour ago');
    expect(formatDataAge(base, base + 3 * 60 * 60_000)).toBe('3 hours ago');
  });
});

describe('timezone and touch copy helpers', () => {
  it('formats common IANA timezones as familiar short labels and handles fallbacks', () => {
    const ref = new Date('2026-12-30T12:00:00Z');
    expect(formatTimezoneShort('America/New_York', ref)).toBe('ET');
    expect(formatTimezoneShort('America/Chicago', ref)).toBe('CT');
    expect(formatTimezoneShort('America/Denver', ref)).toBe('MT');
    expect(formatTimezoneShort('America/Los_Angeles', ref)).toBe('PT');
    expect(formatTimezoneShort('America/Anchorage', ref)).toBe('AKT');
    expect(formatTimezoneShort('Local', ref)).toBe('Local');
    expect(formatTimezoneShort('Invalid/Zone', ref)).toBe('Invalid/Zone');
  });

  it('uses tap wording on touch devices and move/click wording on pointer devices', () => {
    expect(getProbeHintText(true)).toMatch(/tap/i);
    expect(getProbeHintText(true)).not.toMatch(/move over|click/i);
    expect(getProbeHintText(false)).toMatch(/move over/i);
    expect(getProbeHintText(false)).toMatch(/click/i);

    expect(getChartCaptionText(true)).toMatch(/tap/i);
    expect(getChartCaptionText(true)).not.toMatch(/\bclick\b/i);
    expect(getChartCaptionText(false)).toMatch(/\bclick\b/i);
  });
});

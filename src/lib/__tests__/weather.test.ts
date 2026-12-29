import { describe, expect, it } from 'vitest';
import { classifySnowmaking, fToC } from '../psychrometrics';
import { type WeatherHourlyPoint, buildDailyForecasts } from '../weather';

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
    expect(days5[0].bestHour.time).toBe('2026-12-30T23:00');
    expect(days5[0].bestAssessment.id).toBe('good');

    // Day 2: 2026-12-31
    expect(days5[1].dateKey).toBe('2026-12-31');
    expect(days5[1].isToday).toBe(false);
    expect(days5[1].totalHours).toBe(24);
    expect(days5[1].viableHours).toBe(24);
    expect(days5[1].optimalHours).toBe(10); // hours 0..9 (17°F and 19°F)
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

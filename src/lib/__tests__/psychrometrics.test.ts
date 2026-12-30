import { describe, expect, it } from 'vitest';
import {
  SNOWMAKING_ZONES,
  ZONE_THRESHOLDS_C,
  cToF,
  classifySnowmaking,
  computeWetBulbC,
  fToC,
  relativeHumidityForWetBulb,
  stationPressureHpa,
} from '../psychrometrics';

describe('psychrometrics', () => {
  it('matches dry-bulb temperature at 100% relative humidity', () => {
    for (const tf of [0, 15, 25, 32, 40]) {
      const tc = fToC(tf);
      expect(computeWetBulbC(tc, 100, 0)).toBeCloseTo(tc, 3);
      expect(computeWetBulbC(tc, 100, 3000)).toBeCloseTo(tc, 3);
    }
  });

  it('matches standard SMI/NOAA snowmaking reference points at sea level', () => {
    const cases: Array<[number, number, number]> = [
      [38, 15, 27.5],
      [35, 30, 27.1],
      [32, 50, 26.9],
      [30, 70, 27.1],
      [28, 80, 26.2],
      [25, 60, 21.7],
      [20, 50, 16.4],
      [15, 40, 11.4],
      [10, 80, 9.0],
    ];

    for (const [tf, rh, expectedWbF] of cases) {
      const actualWbF = cToF(computeWetBulbC(fToC(tf), rh, 0));
      expect(Math.abs(actualWbF - expectedWbF)).toBeLessThan(0.25);
    }
  });

  it('lowers barometric pressure and wet-bulb temperature at high elevation', () => {
    const pSea = stationPressureHpa(0);
    const pHigh = stationPressureHpa(3000);
    expect(pSea).toBeCloseTo(1013.25, 1);
    expect(pHigh).toBeLessThan(710);

    const wbSeaF = cToF(computeWetBulbC(fToC(36), 20, 0));
    const wbHighF = cToF(computeWetBulbC(fToC(36), 20, 3000));
    expect(wbHighF).toBeLessThan(wbSeaF - 1.5);
  });

  it('round-trips between iso-wet-bulb RH curve and wet-bulb solver within 0.01°C', () => {
    const elevations = [0, 1000, 3000];
    const thresholds = [
      ZONE_THRESHOLDS_C.optimalMaxC,
      ZONE_THRESHOLDS_C.goodMaxC,
      ZONE_THRESHOLDS_C.marginalMaxC,
      ZONE_THRESHOLDS_C.freezingC,
    ];

    for (const elev of elevations) {
      for (const targetWb of thresholds) {
        for (let dryBulb = targetWb; dryBulb <= targetWb + 15; dryBulb += 1.5) {
          const rh = relativeHumidityForWetBulb(dryBulb, targetWb, elev);
          if (rh === null) continue;
          const solvedWb = computeWetBulbC(dryBulb, rh, elev);
          expect(Math.abs(solvedWb - targetWb)).toBeLessThan(0.01);
        }
      }
    }
  });

  it('returns null from relativeHumidityForWetBulb when dryBulb < wetBulb', () => {
    expect(relativeHumidityForWetBulb(-5, 0, 0)).toBeNull();
  });

  it('classifies snowmaking zone boundaries accurately', () => {
    expect(classifySnowmaking(fToC(19.9)).id).toBe('optimal');
    expect(classifySnowmaking(fToC(20.0)).id).toBe('optimal');
    expect(classifySnowmaking(fToC(20.2)).id).toBe('good');
    expect(classifySnowmaking(fToC(25.0)).id).toBe('good');
    expect(classifySnowmaking(fToC(25.2)).id).toBe('marginal');
    expect(classifySnowmaking(fToC(28.0)).id).toBe('marginal');
    expect(classifySnowmaking(fToC(28.2)).id).toBe('too-warm');
    expect(classifySnowmaking(fToC(40.0)).id).toBe('too-warm');
  });

  it('writes snowmaking zone recommendations for skiers rather than operators', () => {
    const operatorPhrases = [
      /run snowmaking systems/i,
      /water-to-air/i,
      /hold off on snowmaking/i,
      /reduced water flow required/i,
      /full-capacity production/i,
    ];
    for (const zone of Object.values(SNOWMAKING_ZONES)) {
      expect(zone.recommendation.trim().length).toBeGreaterThan(0);
      for (const pattern of operatorPhrases) {
        expect(zone.recommendation).not.toMatch(pattern);
      }
    }
  });

  it('does not describe optimal high-humidity conditions as dry', () => {
    const assessment = classifySnowmaking(computeWetBulbC(fToC(15), 98, 0));
    expect(assessment.id).toBe('optimal');
    expect(assessment.summary).not.toMatch(/\bdry\b/i);
    expect(assessment.snowQuality).not.toMatch(/\bdry\b/i);
  });
});

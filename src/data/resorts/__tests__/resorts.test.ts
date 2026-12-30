import { describe, expect, it } from 'vitest';
import {
  findNearestResorts,
  getAllResorts,
  getPacks,
  getResortElevationMeters,
  getSubregions,
  haversineKm,
  validateResortPack,
} from '../index';

describe('modular resort registry', () => {
  it('loads the US pack with valid, uniquely identified resorts across all 6 subregions', () => {
    const packs = getPacks();
    expect(packs.length).toBeGreaterThanOrEqual(1);
    expect(packs[0].packId).toBe('us');

    const resorts = getAllResorts('us');
    expect(resorts.length).toBeGreaterThanOrEqual(80);

    const ids = new Set<string>();
    for (const r of resorts) {
      expect(ids.has(r.id)).toBe(false);
      ids.add(r.id);
      expect(r.lat).toBeGreaterThanOrEqual(-90);
      expect(r.lat).toBeLessThanOrEqual(90);
      expect(r.lon).toBeGreaterThanOrEqual(-180);
      expect(r.lon).toBeLessThanOrEqual(180);
      expect(r.elevationFt.summit).toBeGreaterThanOrEqual(r.elevationFt.base);
      expect(getResortElevationMeters(r, 'mid')).toBeGreaterThanOrEqual(
        getResortElevationMeters(r, 'base'),
      );
      expect(getResortElevationMeters(r, 'summit')).toBeGreaterThanOrEqual(
        getResortElevationMeters(r, 'mid'),
      );
    }

    const subregions = getSubregions('us');
    expect(subregions).toContain('Northeast');
    expect(subregions).toContain('Mid-Atlantic & Southeast');
    expect(subregions).toContain('Midwest');
    expect(subregions).toContain('Rocky Mountains');
    expect(subregions).toContain('West Coast & Sierra');
    expect(subregions).toContain('Pacific Northwest & Alaska');
  });

  it('computes accurate Haversine distances and ranks nearest resorts properly', () => {
    // Denver, CO -> Vail/Breckenridge corridor (~100-110 km)
    const dist = haversineKm(39.7392, -104.9903, 39.4804, -106.0672);
    expect(dist).toBeGreaterThan(90);
    expect(dist).toBeLessThan(105);

    const fromDenver = findNearestResorts(39.7392, -104.9903, 3);
    expect(fromDenver).toHaveLength(3);
    expect(fromDenver[0].distanceKm).toBeLessThanOrEqual(fromDenver[1].distanceKm);
    expect(fromDenver[1].distanceKm).toBeLessThanOrEqual(fromDenver[2].distanceKm);
    expect(['Eldora Mountain', 'Winter Park', 'Arapahoe Basin']).toContain(
      fromDenver[0].resort.name,
    );

    const fromBurlingtonVt = findNearestResorts(44.4759, -73.2121, 3);
    expect(['Stowe Mountain Resort', "Smugglers' Notch", 'Sugarbush']).toContain(
      fromBurlingtonVt[0].resort.name,
    );

    const fromCharlotteNc = findNearestResorts(35.2271, -80.8431, 3);
    expect(['Appalachian Ski Mtn.', 'Sugar Mountain', 'Beech Mountain']).toContain(
      fromCharlotteNc[0].resort.name,
    );
  });

  it('rejects malformed resort packs via validateResortPack', () => {
    expect(() => validateResortPack(null)).toThrow();
    expect(() =>
      validateResortPack({
        packId: 'bad',
        country: 'XX',
        label: 'Bad Pack',
        resorts: [
          {
            id: 'x-1',
            name: 'Invalid Elevation',
            stateOrRegion: 'XX',
            subregion: 'Test',
            lat: 40,
            lon: -100,
            elevationFt: { base: 5000, summit: 3000 },
          },
        ],
      }),
    ).toThrow(/elevationFt/);

    expect(() =>
      validateResortPack({
        packId: '__proto__',
        country: 'XX',
        label: 'Proto Pack',
        resorts: [
          {
            id: 'xx-test',
            name: 'Test',
            stateOrRegion: 'XX',
            subregion: 'Test',
            lat: 40,
            lon: -100,
            elevationFt: { base: 1000, summit: 2000 },
          },
        ],
      }),
    ).toThrow(/packId/);

    expect(() =>
      validateResortPack({
        packId: 'bad',
        country: 'XX',
        label: 'Bad Slug',
        resorts: [
          {
            id: '<script>alert(1)</script>',
            name: 'Test',
            stateOrRegion: 'XX',
            subregion: 'Test',
            lat: 40,
            lon: -100,
            elevationFt: { base: 1000, summit: 2000 },
          },
        ],
      }),
    ).toThrow(/id/);

    expect(() =>
      validateResortPack({
        packId: 'bad',
        country: 'XX',
        label: 'Long Name',
        resorts: [
          {
            id: 'xx-long-name',
            name: 'A'.repeat(101),
            stateOrRegion: 'XX',
            subregion: 'Test',
            lat: 40,
            lon: -100,
            elevationFt: { base: 1000, summit: 2000 },
          },
        ],
      }),
    ).toThrow(/name/);
  });

  it('records no-snowmaking notes for verified natural-snow-only resorts', () => {
    const resorts = getAllResorts('us');
    for (const id of ['us-mi-mount-bohemia', 'us-wa-mt-baker']) {
      const resort = resorts.find((r) => r.id === id);
      expect(resort).toBeDefined();
      expect(resort?.notes).toMatch(/does not have snowmaking/i);
    }
  });

  it('includes newly added Pennsylvania resorts with valid coordinates and elevations', () => {
    const resorts = getAllResorts('us');
    const paResortIds = ['us-pa-hidden-valley', 'us-pa-laurel-mountain', 'us-pa-blue-knob'];
    for (const id of paResortIds) {
      const resort = resorts.find((r) => r.id === id);
      expect(resort).toBeDefined();
      expect(resort?.stateOrRegion).toBe('PA');
      expect(resort?.subregion).toBe('Mid-Atlantic & Southeast');
      expect(resort!.elevationFt.summit).toBeGreaterThan(resort!.elevationFt.base);
      expect(resort!.lat).toBeGreaterThan(39);
      expect(resort!.lat).toBeLessThan(42);
      expect(resort!.lon).toBeGreaterThan(-80);
      expect(resort!.lon).toBeLessThan(-75);
    }
  });
});

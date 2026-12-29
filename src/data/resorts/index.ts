import { type Resort, type ResortPack, validateResortPack } from './schema';

export type { ElevationBand, Resort, ResortElevationFt, ResortPack } from './schema';
export { getResortElevationFt, getResortElevationMeters, validateResortPack } from './schema';

export interface NearestResortResult {
  resort: Resort;
  packId: string;
  distanceKm: number;
}

const rawModules = import.meta.glob<unknown>('./packs/*.json', {
  eager: true,
  import: 'default',
});

const loadedPacks: ResortPack[] = Object.values(rawModules)
  .map((raw) => validateResortPack(raw))
  .sort((a, b) => {
    if (a.packId === 'us' && b.packId !== 'us') return -1;
    if (b.packId === 'us' && a.packId !== 'us') return 1;
    return a.label.localeCompare(b.label);
  });

const globalSeen = new Set<string>();
for (const pack of loadedPacks) {
  for (const resort of pack.resorts) {
    if (globalSeen.has(resort.id)) {
      throw new Error(`Duplicate resort id "${resort.id}" across resort packs.`);
    }
    globalSeen.add(resort.id);
  }
}

export function getPacks(): readonly ResortPack[] {
  return loadedPacks;
}

export function getAllResorts(packId?: string): Resort[] {
  if (!packId || packId === 'all') {
    return loadedPacks.flatMap((pack) => pack.resorts);
  }
  const pack = loadedPacks.find((entry) => entry.packId === packId);
  return pack ? [...pack.resorts] : [];
}

export function getPackIdForResort(resortId: string): string | undefined {
  return loadedPacks.find((pack) => pack.resorts.some((r) => r.id === resortId))?.packId;
}

export function getResortById(id: string): Resort | undefined {
  for (const pack of loadedPacks) {
    const found = pack.resorts.find((r) => r.id === id);
    if (found) return found;
  }
  return undefined;
}

export function getSubregions(packId?: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const resort of getAllResorts(packId)) {
    if (!seen.has(resort.subregion)) {
      seen.add(resort.subregion);
      ordered.push(resort.subregion);
    }
  }
  return ordered;
}

/**
 * Great-circle distance (km) between two WGS84 lat/lon coordinates via Haversine formula.
 */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const EARTH_RADIUS_KM = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function findNearestResorts(
  lat: number,
  lon: number,
  limit = 5,
  packId?: string,
): NearestResortResult[] {
  const targetPacks =
    !packId || packId === 'all'
      ? loadedPacks
      : loadedPacks.filter((pack) => pack.packId === packId);

  const ranked: NearestResortResult[] = [];
  for (const pack of targetPacks) {
    for (const resort of pack.resorts) {
      ranked.push({
        resort,
        packId: pack.packId,
        distanceKm: haversineKm(lat, lon, resort.lat, resort.lon),
      });
    }
  }

  ranked.sort((a, b) => a.distanceKm - b.distanceKm);
  return ranked.slice(0, Math.max(0, limit));
}

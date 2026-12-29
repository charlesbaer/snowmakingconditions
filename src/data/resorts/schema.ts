import { ftToM } from '../../lib/psychrometrics';

export type ElevationBand = 'base' | 'mid' | 'summit';

export interface ResortElevationFt {
  base: number;
  summit: number;
}

export interface Resort {
  id: string;
  name: string;
  stateOrRegion: string;
  subregion: string;
  lat: number;
  lon: number;
  elevationFt: ResortElevationFt;
  notes?: string;
}

export interface ResortPack {
  packId: string;
  country: string;
  label: string;
  resorts: Resort[];
}

export function getResortElevationFt(resort: Resort, band: ElevationBand): number {
  if (band === 'base') return resort.elevationFt.base;
  if (band === 'summit') return resort.elevationFt.summit;
  return Math.round((resort.elevationFt.base + resort.elevationFt.summit) / 2);
}

export function getResortElevationMeters(resort: Resort, band: ElevationBand): number {
  return Math.round(ftToM(getResortElevationFt(resort, band)));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateResortPack(raw: unknown): ResortPack {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Resort pack must be an object.');
  }

  const candidate = raw as Partial<ResortPack>;
  if (typeof candidate.packId !== 'string' || !candidate.packId.trim()) {
    throw new Error('Resort pack is missing a valid packId.');
  }
  if (typeof candidate.country !== 'string' || !candidate.country.trim()) {
    throw new Error(`Resort pack "${candidate.packId}" is missing a valid country.`);
  }
  if (typeof candidate.label !== 'string' || !candidate.label.trim()) {
    throw new Error(`Resort pack "${candidate.packId}" is missing a valid label.`);
  }
  if (!Array.isArray(candidate.resorts) || candidate.resorts.length === 0) {
    throw new Error(`Resort pack "${candidate.packId}" must include at least one resort.`);
  }

  const seenIds = new Set<string>();
  const resorts: Resort[] = candidate.resorts.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Resort pack "${candidate.packId}" entry #${idx} must be an object.`);
    }
    const r = entry as Partial<Resort>;
    if (typeof r.id !== 'string' || !r.id.trim()) {
      throw new Error(`Resort pack "${candidate.packId}" entry #${idx} is missing a valid id.`);
    }
    if (seenIds.has(r.id)) {
      throw new Error(`Duplicate resort id "${r.id}" in pack "${candidate.packId}".`);
    }
    seenIds.add(r.id);

    if (typeof r.name !== 'string' || !r.name.trim()) {
      throw new Error(`Resort "${r.id}" is missing a valid name.`);
    }
    if (typeof r.stateOrRegion !== 'string' || !r.stateOrRegion.trim()) {
      throw new Error(`Resort "${r.id}" is missing a valid stateOrRegion.`);
    }
    if (typeof r.subregion !== 'string' || !r.subregion.trim()) {
      throw new Error(`Resort "${r.id}" is missing a valid subregion.`);
    }
    if (!isFiniteNumber(r.lat) || r.lat < -90 || r.lat > 90) {
      throw new Error(`Resort "${r.id}" has invalid latitude: ${String(r.lat)}.`);
    }
    if (!isFiniteNumber(r.lon) || r.lon < -180 || r.lon > 180) {
      throw new Error(`Resort "${r.id}" has invalid longitude: ${String(r.lon)}.`);
    }
    if (
      !r.elevationFt ||
      !isFiniteNumber(r.elevationFt.base) ||
      !isFiniteNumber(r.elevationFt.summit) ||
      r.elevationFt.base < 0 ||
      r.elevationFt.summit < r.elevationFt.base
    ) {
      throw new Error(`Resort "${r.id}" has invalid elevationFt values.`);
    }

    return {
      id: r.id,
      name: r.name,
      stateOrRegion: r.stateOrRegion,
      subregion: r.subregion,
      lat: r.lat,
      lon: r.lon,
      elevationFt: {
        base: r.elevationFt.base,
        summit: r.elevationFt.summit,
      },
      ...(typeof r.notes === 'string' && r.notes.trim() ? { notes: r.notes.trim() } : {}),
    };
  });

  return {
    packId: candidate.packId,
    country: candidate.country,
    label: candidate.label,
    resorts,
  };
}

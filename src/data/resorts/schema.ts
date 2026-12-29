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

const PACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const RESORT_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_ELEVATION_FT = 30_000;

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

function isValidString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

function isSafeSlug(value: unknown, pattern: RegExp): value is string {
  return typeof value === 'string' && !FORBIDDEN_KEYS.has(value) && pattern.test(value);
}

export function validateResortPack(raw: unknown): ResortPack {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Resort pack must be an object.');
  }

  const candidate = raw as Partial<ResortPack>;
  if (!isSafeSlug(candidate.packId, PACK_ID_RE)) {
    throw new Error('Resort pack is missing a valid packId.');
  }
  if (!isValidString(candidate.country, 64)) {
    throw new Error(`Resort pack "${candidate.packId}" is missing a valid country.`);
  }
  if (!isValidString(candidate.label, 80)) {
    throw new Error(`Resort pack "${candidate.packId}" is missing a valid label.`);
  }
  if (!Array.isArray(candidate.resorts) || candidate.resorts.length === 0) {
    throw new Error(`Resort pack "${candidate.packId}" must include at least one resort.`);
  }

  const seenIds = new Set<string>();
  const resorts: Resort[] = candidate.resorts.map((entry, idx) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Resort pack "${candidate.packId}" entry #${idx} must be an object.`);
    }
    const r = entry as Partial<Resort>;
    if (!isSafeSlug(r.id, RESORT_ID_RE)) {
      throw new Error(`Resort pack "${candidate.packId}" entry #${idx} is missing a valid id.`);
    }
    if (seenIds.has(r.id)) {
      throw new Error(`Duplicate resort id "${r.id}" in pack "${candidate.packId}".`);
    }
    seenIds.add(r.id);

    if (!isValidString(r.name, 100)) {
      throw new Error(`Resort "${r.id}" is missing a valid name.`);
    }
    if (!isValidString(r.stateOrRegion, 32)) {
      throw new Error(`Resort "${r.id}" is missing a valid stateOrRegion.`);
    }
    if (!isValidString(r.subregion, 64)) {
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
      r.elevationFt.summit < r.elevationFt.base ||
      r.elevationFt.summit > MAX_ELEVATION_FT
    ) {
      throw new Error(`Resort "${r.id}" has invalid elevationFt values.`);
    }

    const notes =
      typeof r.notes === 'string' && r.notes.trim() && r.notes.length <= 280
        ? r.notes.trim()
        : undefined;
    if (r.notes !== undefined && (typeof r.notes !== 'string' || r.notes.length > 280)) {
      throw new Error(`Resort "${r.id}" has invalid notes value.`);
    }

    return {
      id: r.id,
      name: r.name.trim(),
      stateOrRegion: r.stateOrRegion.trim(),
      subregion: r.subregion.trim(),
      lat: r.lat,
      lon: r.lon,
      elevationFt: {
        base: r.elevationFt.base,
        summit: r.elevationFt.summit,
      },
      ...(notes ? { notes } : {}),
    };
  });

  return {
    packId: candidate.packId,
    country: candidate.country.trim(),
    label: candidate.label.trim(),
    resorts,
  };
}

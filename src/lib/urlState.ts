import type { ElevationBand, Resort } from '../data/resorts';

const VALID_BANDS = new Set<ElevationBand>(['base', 'mid', 'summit']);

export function parseBandParam(value: string | null): ElevationBand | null {
  if (value !== null && VALID_BANDS.has(value as ElevationBand)) {
    return value as ElevationBand;
  }
  return null;
}

export function resolveInitialBand(search: string, savedBand: string | null): ElevationBand {
  const params = new URLSearchParams(search);
  return parseBandParam(params.get('band')) ?? parseBandParam(savedBand) ?? 'mid';
}

export function buildShareUrl(currentHref: string, resortId: string, band: ElevationBand): string {
  const url = new URL(currentHref);
  url.searchParams.set('resort', resortId);
  url.searchParams.set('band', band);
  return url.toString();
}

export function formatDocumentTitle(resort: Pick<Resort, 'name' | 'stateOrRegion'>): string {
  return `${resort.name} (${resort.stateOrRegion}) — Snowmaking Conditions`;
}

import { type Resort, getAllResorts, getResortById } from '../data/resorts';

const MAX_DISPLAY_SLUG_LEN = 64;

export interface InitialResortSelection {
  resortId: string;
  unknownRequestedResort: string | null;
}

/**
 * Strip ASCII control characters, collapse whitespace, and cap length before
 * displaying an untrusted URL resort slug via textContent.
 */
export function sanitizeRequestedResortSlug(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= MAX_DISPLAY_SLUG_LEN) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_DISPLAY_SLUG_LEN)}…`;
}

export function resolveInitialResortSelection(
  urlResortParam: string | null,
  savedResortId: string | null,
  defaultResortId: string,
): InitialResortSelection {
  const hasUrlParam = urlResortParam !== null && urlResortParam.trim().length > 0;
  if (hasUrlParam && getResortById(urlResortParam)) {
    return {
      resortId: urlResortParam,
      unknownRequestedResort: null,
    };
  }

  const fallback =
    (savedResortId && getResortById(savedResortId) ? savedResortId : null) ??
    getResortById(defaultResortId)?.id ??
    getAllResorts()[0].id;

  return {
    resortId: fallback,
    unknownRequestedResort: hasUrlParam ? sanitizeRequestedResortSlug(urlResortParam) : null,
  };
}

export function formatUnknownResortMessage(
  requestedSlug: string,
  fallbackResort: Pick<Resort, 'name' | 'stateOrRegion'>,
): string {
  return `Resort "${requestedSlug}" was not found. Showing ${fallbackResort.name} (${fallbackResort.stateOrRegion}) instead — choose another resort from the list above.`;
}

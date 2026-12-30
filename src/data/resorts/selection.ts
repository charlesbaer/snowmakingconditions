import { getAllResorts, getResortById } from './index';

export function resolveInitialResort(
  fromUrl: string | null,
  fromStorage: string | null,
  defaultResortId: string,
): { resortId: string; unknownLinkedResort: boolean } {
  if (fromUrl && getResortById(fromUrl)) return { resortId: fromUrl, unknownLinkedResort: false };
  const unknownLinkedResort = fromUrl !== null;
  if (fromStorage && getResortById(fromStorage)) return { resortId: fromStorage, unknownLinkedResort };
  const fallback = getResortById(defaultResortId) ?? getAllResorts()[0];
  return { resortId: fallback.id, unknownLinkedResort };
}

import { describe, expect, it } from 'vitest';
import {
  formatUnknownResortMessage,
  resolveInitialResortSelection,
  sanitizeRequestedResortSlug,
} from '../resortLookup';

describe('resortLookup', () => {
  it('returns the requested resort without notice when the URL slug is valid', () => {
    const result = resolveInitialResortSelection('us-pa-seven-springs', 'us-vt-stowe', 'us-vt-killington');
    expect(result).toEqual({
      resortId: 'us-pa-seven-springs',
      unknownRequestedResort: null,
    });
  });

  it('falls back to default and flags unknown resort slug when no saved resort exists', () => {
    const result = resolveInitialResortSelection('us-pa-hidden-valley', null, 'us-vt-killington');
    expect(result).toEqual({
      resortId: 'us-vt-killington',
      unknownRequestedResort: 'us-pa-hidden-valley',
    });

    const msg = formatUnknownResortMessage(result.unknownRequestedResort!, {
      name: 'Killington',
      stateOrRegion: 'VT',
    });
    expect(msg).toContain('us-pa-hidden-valley');
    expect(msg).toContain('Killington (VT)');
    expect(msg).toMatch(/choose another/i);
  });

  it('falls back to savedResortId when valid and still flags unknown URL slug', () => {
    const result = resolveInitialResortSelection('us-pa-hidden-valley', 'us-vt-stowe', 'us-vt-killington');
    expect(result).toEqual({
      resortId: 'us-vt-stowe',
      unknownRequestedResort: 'us-pa-hidden-valley',
    });
  });

  it('ignores blank or whitespace-only resort params without showing an error', () => {
    expect(resolveInitialResortSelection('   ', null, 'us-vt-killington')).toEqual({
      resortId: 'us-vt-killington',
      unknownRequestedResort: null,
    });
    expect(resolveInitialResortSelection(null, 'us-vt-stowe', 'us-vt-killington')).toEqual({
      resortId: 'us-vt-stowe',
      unknownRequestedResort: null,
    });
  });

  it('sanitizes control characters and truncates overly long resort slugs', () => {
    const dirty = `  bad\u0000\n\tresort   ${'x'.repeat(100)}  `;
    const clean = sanitizeRequestedResortSlug(dirty);
    expect(clean).not.toMatch(/[\u0000-\u001f\u007f]/);
    expect(clean.length).toBeLessThanOrEqual(65);
    expect(clean.endsWith('…')).toBe(true);
  });
});

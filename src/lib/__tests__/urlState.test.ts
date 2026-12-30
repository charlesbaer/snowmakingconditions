import { describe, expect, it } from 'vitest';
import {
  buildShareUrl,
  formatDocumentTitle,
  parseBandParam,
  resolveInitialBand,
} from '../urlState';

describe('urlState', () => {
  it('accepts only base, mid, and summit from parseBandParam', () => {
    expect(parseBandParam('base')).toBe('base');
    expect(parseBandParam('mid')).toBe('mid');
    expect(parseBandParam('summit')).toBe('summit');
    expect(parseBandParam(null)).toBeNull();
    expect(parseBandParam('')).toBeNull();
    expect(parseBandParam('top')).toBeNull();
    expect(parseBandParam('<script>')).toBeNull();
    expect(parseBandParam('SUMMIT')).toBeNull();
  });

  it('prioritizes URL ?band= over saved localStorage band and defaults to mid', () => {
    expect(resolveInitialBand('?resort=us-vt-killington&band=summit', 'base')).toBe('summit');
    expect(resolveInitialBand('?resort=us-vt-killington&band=invalid', 'base')).toBe('base');
    expect(resolveInitialBand('?resort=us-vt-killington', 'summit')).toBe('summit');
    expect(resolveInitialBand('', null)).toBe('mid');
    expect(resolveInitialBand('?band=bogus', 'bogus')).toBe('mid');
  });

  it('sets both resort and band query params cleanly via buildShareUrl', () => {
    const out = buildShareUrl(
      'https://charlesbaer.github.io/snowmakingconditions/?foo=bar',
      'us-pa-seven-springs',
      'summit',
    );
    const parsed = new URL(out);
    expect(parsed.searchParams.get('resort')).toBe('us-pa-seven-springs');
    expect(parsed.searchParams.get('band')).toBe('summit');
    expect(parsed.searchParams.get('foo')).toBe('bar');
  });

  it('front-loads resort name and state in formatDocumentTitle', () => {
    expect(formatDocumentTitle({ name: 'Seven Springs', stateOrRegion: 'PA' })).toBe(
      'Seven Springs (PA) — Snowmaking Conditions',
    );
  });
});

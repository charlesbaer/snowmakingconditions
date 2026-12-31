import { describe, expect, it } from 'vitest';
import { DEFAULT_RESORT_ID, resolveInitialResort } from '../selection';
import { getAllResorts, getResortById } from '../index';

const DEFAULT = DEFAULT_RESORT_ID;
const SAVED = getAllResorts().find((r) => r.id !== DEFAULT)!.id;

describe('initial resort selection', () => {
  it('gives a valid shared link precedence over a saved resort', () => {
    expect(resolveInitialResort(DEFAULT, SAVED, DEFAULT)).toEqual({
      resortId: DEFAULT, unknownLinkedResort: false,
    });
  });
  it('flags an unknown link while selecting the valid default', () => {
    expect(resolveInitialResort('unknown-test-resort', null, DEFAULT)).toEqual({
      resortId: DEFAULT, unknownLinkedResort: true,
    });
  });
  it('resolves newly added catalog resorts such as Hidden Valley from link', () => {
    expect(resolveInitialResort('us-pa-hidden-valley', null, DEFAULT)).toEqual({
      resortId: 'us-pa-hidden-valley', unknownLinkedResort: false,
    });
  });
  it('flags an unknown link even when a different valid resort was saved', () => {
    expect(resolveInitialResort('missing-resort', SAVED, DEFAULT)).toEqual({
      resortId: SAVED, unknownLinkedResort: true,
    });
  });
  it('flags an explicitly empty resort parameter', () => {
    expect(resolveInitialResort('', SAVED, DEFAULT)).toEqual({
      resortId: SAVED, unknownLinkedResort: true,
    });
  });
  it('does not report an unknown link when loading the saved resort without a URL parameter', () => {
    expect(resolveInitialResort(null, SAVED, DEFAULT)).toEqual({
      resortId: SAVED, unknownLinkedResort: false,
    });
  });
  it('does not report a link warning for absent or stale storage', () => {
    for (const stored of [null, 'stale-storage']) {
      expect(resolveInitialResort(null, stored, DEFAULT)).toEqual({
        resortId: DEFAULT, unknownLinkedResort: false,
      });
    }
  });
  it('flags unknown URL even when stored resort is stale', () => {
    expect(resolveInitialResort('unknown-link', 'stale-storage', DEFAULT)).toEqual({
      resortId: DEFAULT, unknownLinkedResort: true,
    });
  });
  it('keeps the existing first-catalog-resort fallback when the configured default is absent', () => {
    expect(resolveInitialResort(null, null, 'unknown-default')).toEqual({
      resortId: getAllResorts()[0].id, unknownLinkedResort: false,
    });
  });
  it('defaults to Seven Springs PA as the configured default resort', () => {
    expect(DEFAULT_RESORT_ID).toBe('us-pa-seven-springs');
    const resort = getResortById(DEFAULT_RESORT_ID);
    expect(resort).toBeDefined();
    expect(resort?.name).toBe('Seven Springs');
    expect(resort?.stateOrRegion).toBe('PA');
  });
  it('resolves the configured default resort when no URL or storage is present', () => {
    expect(resolveInitialResort(null, null)).toEqual({
      resortId: 'us-pa-seven-springs',
      unknownLinkedResort: false,
    });
  });
});

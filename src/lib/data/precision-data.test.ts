import { describe, expect, it } from 'vitest';
import ranges from './lab-ranges.json';

/**
 * `precisionData` exists to stop a precision figure being quoted away from the conditions
 * that produced it. These tests enforce that: an entry that has lost its method or its
 * concentration is not usable, an entry that claims a direct read it never had is
 * dishonest, and a dispersion silently transferred away from its published level is
 * worse than none.
 */
describe('precisionData entries', () => {
  const entries = ranges.precisionData.entries;

  it('has entries at all', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it('always states the method', () => {
    for (const entry of entries) expect(entry.method, entry.element).toBeTruthy();
  });

  it('never carries a dispersion without the concentration it belongs to', () => {
    // A dispersion with no level cannot be matched to a reading. The extractor refuses
    // to emit one, so none should ever reach here.
    for (const entry of entries) {
      expect(typeof entry.levelValue, entry.element).toBe('number');
      expect(entry.levelUnit, entry.element).toBeTruthy();
    }
  });

  it('carries every field, because the extraction refuses a partial row', () => {
    for (const entry of entries) {
      const where = `${entry.element} @${entry.levelValue}`;
      expect(typeof entry.accuracyPercent, where).toBe('number');
      expect(typeof entry.dispersionPercent, where).toBe('number');
      expect(typeof entry.measurements, where).toBe('number');
      expect(entry.materialType, where).toBeTruthy();
      expect(entry.timeSpan, where).toBeTruthy();
    }
  });

  it('carries a dated source on every entry', () => {
    for (const entry of entries) {
      expect(entry.source.url, entry.element).toMatch(/^https:\/\//);
      expect(entry.source.retrieved, entry.element).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(typeof entry.source.readDirectly, entry.element).toBe('boolean');
    }
  });

  it('says how a source behind a 403 was obtained', () => {
    // reef2reef refuses script clients. The document was read here — the user supplied the
    // file — so `readDirectly` is true, but the route has to be on the record, because the
    // URL alone will not reproduce it.
    for (const entry of entries) {
      if (!/reef2reef/i.test(entry.source.url)) continue;
      expect(entry.source.obtainedVia, entry.element).toMatch(/supplied by the user/);
      expect(entry.source.pdfInRepo, entry.element).toBe(false);
    }
  });

  it('keeps accuracy and dispersion as separate numbers on every row', () => {
    // A bias does not average out; a dispersion does. Collapsing them would hide both.
    for (const entry of entries) {
      expect(entry.accuracyPercent, entry.element).not.toBe(entry.dispersionPercent);
    }
    expect(ranges.precisionData._systematicBias._notInTheNoiseThreshold).toMatch(/never enter a noise threshold/);
  });

  it('records that bias is level-dependent and can change sign', () => {
    // Lead reads 90% at 1-10 ppb and 115% on a CRM at 0.098 ppb. A single per-element bias
    // figure would be wrong at one end, exactly as a single dispersion would be.
    const lead = entries.filter((e) => e.element === 'Pb');
    expect(lead.some((e) => e.accuracyPercent < 95)).toBe(true);
    expect(lead.some((e) => e.accuracyPercent > 110)).toBe(true);
    expect(ranges.precisionData._systematicBias._levelDependent).toMatch(/change sign/);
  });

  it('types no dispersion it cannot type', () => {
    // The source writes "(±X)%" without saying what X is. Until the author answers, every
    // dispersion is 'unspecified' and no confidence interval may be built on it.
    for (const entry of entries) {
      if (entry.dispersionPercent == null) continue;
      expect(entry.dispersionType, entry.element).toBe('unspecified');
    }
    expect(ranges.precisionData._dispersionTypeUnresolved.status).toMatch(/unanswered/);
  });

  it('covers the major elements — every one but chloride', () => {
    const covered = new Set(entries.map((e) => e.element));
    for (const symbol of ['Ca', 'Mg', 'K', 'Na', 'Sr', 'B', 'Br', 'F', 'S', 'KH']) {
      expect(covered.has(symbol), symbol).toBe(true);
    }
    // Chloride is absent from the document. The most abundant ion in seawater is the one
    // major with no published dispersion, and that must not quietly read as covered.
    expect(covered.has('Cl')).toBe(false);
    expect(ranges.precisionData._coverage.majorsNotCovered).toEqual(['Cl']);
    expect(ranges.precisionData._coverage.majorElementsCovered).toBe(false);
    expect(ranges.precisionData._coverage._majorsNote).toMatch(/chloride/i);
  });

  it('keeps the source out of the repository', () => {
    expect(ranges.precisionData._source.pdfInRepo).toBe(false);
    expect(ranges.precisionData._sourceNotRedistributed).toMatch(/NOT\s+committed/);
  });

  it('keeps the borrowed literature figure as context only', () => {
    const floor = ranges.measurementUncertainty.literatureRepeatability;
    expect(floor.role).toBe('context-only');
    expect(floor.borrowed).toBe(true);
    expect(floor.notFromTheLabs).toBe(true);
    expect(ranges.measurementUncertainty.noiseThreshold.inUse).toBe(false);
  });

  it('states that a per-element constant is not valid', () => {
    expect(ranges.precisionData._dispersionVariesWithLevel.holds).toBe(true);
    expect(ranges.precisionData._dispersionVariesWithLevel.rule).toMatch(/Never take a per-element dispersion/);
    expect(ranges.precisionData._dispersionVariesWithLevel.rule).toMatch(/exact published level/);
    expect(ranges.precisionData._dispersionVariesWithLevel.rule).not.toMatch(/interpolat/i);
  });
});

import { describe, expect, it } from 'vitest';
import { deviationWeight, dispersionFor, toCommonBasis } from './dispersion.mjs';
import ranges from '@/lib/data/lab-ranges.json';
import {
  analyse,
  dispersionForView,
  salinityContribution,
  weightForView,
  weightUnderSalinityError,
} from '@/lib/analysis';
import { parse } from '@/lib/parsers/ati';
import { readFileSync } from 'node:fs';

const entries = ranges.precisionData.entries;

/** Numerical fixture used to exercise the Oceamo-only weighting path. */
function analyseAsOceamo(path: string) {
  const parsed = parse(readFileSync(path, 'utf8'))[0];
  return analyse({ ...parsed, lab: 'oceamo' });
}

describe('putting levels and readings on one basis', () => {
  it('treats ppb as µg/L and ppm as mg/L', () => {
    expect(toCommonBasis(1, 'ppb')).toEqual({ scale: 'concentration', value: 1 });
    expect(toCommonBasis(1, 'µg/l')).toEqual({ scale: 'concentration', value: 1 });
    expect(toCommonBasis(1, 'ppm')).toEqual({ scale: 'concentration', value: 1000 });
    expect(toCommonBasis(1, 'mg/l')).toEqual({ scale: 'concentration', value: 1000 });
  });

  it('keeps °dKH on its own scale, so it can never be compared with a concentration', () => {
    expect(toCommonBasis(7, '°dKH')!.scale).toBe('dkh');
    expect(toCommonBasis(7, '°dKH')!.scale).not.toBe(toCommonBasis(7, 'ppm')!.scale);
  });

  it('accepts the µ the parser actually emits, not only the one we would type', () => {
    // U+03BC (Greek mu) and U+00B5 (micro sign) both occur in the wild.
    expect(toCommonBasis(5, 'μg/l')).toEqual(toCommonBasis(5, 'µg/l'));
  });
});

describe('the applicable dispersion', () => {
  it('refuses to interpolate between two published levels', () => {
    // Calcium is characterised at 400 and 550 ppm. The source publishes no model at 475.
    const d = dispersionFor(entries, 'Ca', 475, 'mg/L');
    expect(d.status).toBe('between-published');
    expect(d.percent).toBeNull();
    expect(d.basis).toMatch(/between published levels at 400 and 550 ppm/);
    expect(d.caveat).toMatch(/No interpolation model is published/);
  });

  it('returns the published figure unchanged when the reading sits on a level', () => {
    const d = dispersionFor(entries, 'Ca', 400, 'mg/L');
    expect(d.status).toBe('at-level');
    expect(d.percent).toBe(0.74);
    expect(d.isBound).toBe(false);
  });

  it('never applies a figure below the published range', () => {
    // Titanium is published at 1, 5 and 10 ppb. A reading at 0.2 ppb is off the bottom,
    // which is exactly where dispersion is worst and least known.
    const d = dispersionFor(entries, 'Ti', 0.2, 'µg/L');
    expect(d.status).toBe('below-published');
    expect(d.percent).toBeNull();
    expect(d.isBound).toBe(true);
    expect(d.caveat).toMatch(/is not applied here/);
  });

  it('never extrapolates above the published range either', () => {
    const d = dispersionFor(entries, 'Ti', 500, 'µg/L');
    expect(d.status).toBe('above-published');
    expect(d.percent).toBeNull();
    expect(d.isBound).toBe(true);
    expect(d.caveat).toMatch(/is not applied here/);
  });

  it('says so when nothing is published, rather than substituting anything', () => {
    // Chloride: the most abundant ion in seawater, absent from the only dataset that
    // publishes dispersion at all. This must not fall through to the borrowed EPA figure.
    const d = dispersionFor(entries, 'Cl', 19000, 'mg/L');
    expect(d.percent).toBeNull();
    expect(d.status).toBe('no-data');
    expect(d.basis).toMatch(/no applicable published dispersion/);
  });

  it('refuses to compare a °dKH reading against ppm levels', () => {
    const d = dispersionFor(entries, 'KH', 7, '°dKH');
    expect(d.percent).not.toBeNull();
    // and the reverse: a concentration parameter asked for in dKH gets nothing
    expect(dispersionFor(entries, 'Ca', 7.5, '°dKH').percent).toBeNull();
  });

  it('has no figure for a parameter measured but never characterised', () => {
    expect(dispersionFor(entries, 'Ag', 1, 'µg/L').percent).toBeNull();
  });
});

describe('the weight of a gap', () => {
  it('counts the distance from seawater in multiples of the dispersion', () => {
    // 10% away from seawater, on a method with ±5% spread. Not 2x on both sides: the
    // dispersion is a percentage of the *reading*, so the same 10% gap is weighed against
    // a wider spread above seawater than below it. That asymmetry is the correction.
    // Dividing gap% by dispersion% cancelled the two bases and hid it.
    expect(deviationWeight(1.1, 5)).toBeCloseTo(2 / 1.1, 10);
    expect(deviationWeight(0.9, 5)).toBeCloseTo(2 / 0.9, 10);
    expect(deviationWeight(0.9, 5)!).toBeGreaterThan(deviationWeight(1.1, 5)!);
  });

  it('saturates instead of running away, once the reading leaves the reference behind', () => {
    // The gap becomes the reading, so the answer converges on 100 / dispersion and stops
    // varying with distance. The calculation cannot be presented as a distance.
    expect(deviationWeight(100, 5)).toBeCloseTo(19.8, 2);
    expect(deviationWeight(1000, 5)).toBeCloseTo(19.98, 2);
    expect(deviationWeight(100, 5)!).toBeLessThan(100 / 5);
  });

  it('has nothing to say about a reading of zero', () => {
    // A ratio of zero is a reading of zero, and there is no dispersion of it to divide by.
    expect(deviationWeight(0, 5)).toBeNull();
  });

  it('is null when either half is missing, never zero', () => {
    // Zero would read as "no gap", which is a claim. Null is the absence of one.
    expect(deviationWeight(null, 5)).toBeNull();
    expect(deviationWeight(1.1, null)).toBeNull();
    expect(deviationWeight(1.1, 0)).toBeNull();
  });
});

describe('on a real ATI report', () => {
  const report = parse(readFileSync('fixtures/real/ati/ati-nsw-charge-208.txt', 'utf8'))[0];
  const analysis = analyse(report);
  const rows = analysis.rows;
  const row = (symbol: string) => rows.find((r) => r.symbol === symbol)!;

  it('gives every row an explicit non-applicable result instead of borrowing Oceamo', () => {
    for (const r of rows) {
      for (const view of ['normalized', 'as-measured'] as const) {
        const dispersion = dispersionForView(r, view);
        expect(dispersion.percent, `${r.symbol}/${view}`).toBeNull();
        expect(dispersion.basis, `${r.symbol}/${view}`).toMatch(/ATI-specific/);
        expect(dispersion.caveat, `${r.symbol}/${view}`).toMatch(/not transferred/);
        expect(weightForView(r, view), `${r.symbol}/${view}`).toBeNull();
      }
    }
  });

  it('gives a below-detection row no dispersion, because there is no value to place', () => {
    expect(row('Ti').status).toBe('below_detection');
    expect(dispersionForView(row('Ti'), 'normalized').percent).toBeNull();
  });

  it('leaves chloride with no figure and no substitute', () => {
    expect(dispersionForView(row('Cl'), 'normalized').percent).toBeNull();
    expect(weightForView(row('Cl'), 'normalized')).toBeNull();
  });
});

describe('the weight and the axis move together', () => {
  const analysis = analyseAsOceamo('fixtures/real/ati/ati-absolute-ocean-charge-2.txt');
  const row = (symbol: string) => analysis.rows.find((r) => r.symbol === symbol)!;

  it('withholds a weight when the displayed concentration is not a published level', () => {
    for (const symbol of ['Mg', 'Ca', 'K', 'Na', 'Sr', 'B']) {
      for (const view of ['normalized', 'as-measured'] as const) {
        const r = row(symbol);
        expect(dispersionForView(r, view).percent, `${symbol}/${view}`).toBeNull();
        expect(weightForView(r, view), `${symbol}/${view}`).toBeNull();
      }
    }
  });
});

describe('how much of a gap is the salinity correction', () => {
  const analysis = analyseAsOceamo('fixtures/real/ati/ati-absolute-ocean-charge-2.txt');
  const row = (symbol: string) => analysis.rows.find((r) => r.symbol === symbol)!;

  it('attributes more than half of the magnesium gap to the rescaling', () => {
    const c = salinityContribution(row('Mg'), analysis, 'normalized')!;
    expect(c.gapRawPercent).toBeCloseTo(0.66, 2);
    expect(c.gapNormalizedPercent).toBeCloseTo(1.365, 2);
    expect(c.shiftPoints).toBeCloseTo(0.705, 2);
    expect(c.widened).toBe(true);
    expect(c.share!).toBeGreaterThan(0.5);
  });

  it('never reports a share above 100%, where the correction shrank the gap', () => {
    // Ca, K, Na and S sit above seawater on this bottle, so rescaling pulls them towards
    // it. Dividing the shift by what is left gave 444% for calcium — a number that is not
    // a share of anything. Both gaps are reported instead, and `share` is withheld.
    for (const symbol of ['Ca', 'K', 'Na', 'S']) {
      const c = salinityContribution(row(symbol), analysis, 'normalized')!;
      expect(c.widened, symbol).toBe(false);
      expect(c.share, symbol).toBeNull();
      expect(c.gapNormalizedPercent, symbol).toBeLessThan(c.gapRawPercent);
    }
    for (const r of analysis.rows) {
      const c = salinityContribution(r, analysis, 'normalized');
      if (c?.share != null) expect(c.share, r.symbol).toBeLessThanOrEqual(1);
    }
  });

  it('does not arise in the raw view, or on a non-conservative element', () => {
    expect(salinityContribution(row('Mg'), analysis, 'as-measured')).toBeNull();
    expect(salinityContribution(row('Fe'), analysis, 'normalized')).toBeNull();
  });

  it('shifts every conservative element by the same proportion', () => {
    // The correction is one multiplier. That is exactly why a large shift says nothing
    // about the element it lands on.
    const factor = analysis.normalization.factor!;
    for (const symbol of ['Mg', 'Ca', 'K', 'Na']) {
      const r = row(symbol);
      const c = salinityContribution(r, analysis, 'normalized')!;
      expect(c.shiftPoints, symbol).toBeCloseTo(Math.abs(r.ratio! * (factor - 1)) * 100, 8);
    }
  });
});

describe('sensitivity of a normalised weight to the salinity reading', () => {
  const analysis = analyseAsOceamo('fixtures/real/ati/ati-absolute-ocean-charge-2.txt');
  const row = (symbol: string) => analysis.rows.find((r) => r.symbol === symbol)!;

  it('withholds sensitivity when no exact-level dispersion applies', () => {
    expect(weightUnderSalinityError(row('Mg'), analysis, 0.25)).toBeNull();
  });

  it('offers nothing for a non-conservative element, which the factor never touches', () => {
    expect(weightUnderSalinityError(row('Fe'), analysis, 0.25)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CONSERVATIVE_ELEMENTS,
  SCALE_MAX_RATIO,
  SCALE_MIN_RATIO,
  analyse,
  isPinned,
  offScaleReasonText,
  ratioFor,
  scalePosition,
  valueFor,
} from './analysis';
import { parse } from '@/lib/parsers/ati';

const report = parse(readFileSync('fixtures/real/ati/ati-nsw-charge-208.txt', 'utf8'))[0];
const legacy = parse(readFileSync('fixtures/real/ati/ati-absolute-ocean-charge-2.txt', 'utf8'))[0];

describe('analyse', () => {
  const { rows } = analyse(report);
  const row = (symbol: string) => rows.find((r) => r.symbol === symbol)!;

  it('keeps every measurement, none silently dropped', () => {
    expect(rows.length).toBe(report.measurements.length);
  });

  it('always carries a unit, on every row, whatever the status', () => {
    for (const r of rows) expect(r.displayUnit, r.symbol).toMatch(/\S/);
  });

  it('does not borrow Oceamo method attribution for ATI rows', () => {
    for (const r of rows) expect(r.measurementFamily, r.symbol).toBeTruthy();
    for (const r of rows) expect(r.measurementFamily, r.symbol).toBe('unknown');
  });

  it('normalises by salinity across families, because that is a chemistry rule not a method one', () => {
    // Method attribution is unknown for ATI, but constant-proportion chemistry still
    // permits the salinity rescaling.
    expect(row('Cl').conservative).toBe(true);
    expect(row('Cl').measurementFamily).toBe('unknown');
  });

  it('shows majors in mg/L and traces in µg/L', () => {
    expect(row('Ca')).toMatchObject({ displayUnit: 'mg/L', displayValue: 407.8 });
    expect(row('Li')).toMatchObject({ displayUnit: 'µg/L', displayValue: 182.1 });
  });

  it('puts a measured major with a sourced reference on the scale', () => {
    const calcium = row('Ca');
    expect(calcium.offScale).toBeNull();
    expect(calcium.referenceValue).toBeCloseTo(421.7, 1);
    expect(calcium.ratio).toBeCloseTo(407.8 / 421.704, 3);
  });

  it('keeps a below-detection element visible but off the scale', () => {
    const zinc = row('Zn');
    expect(zinc.status).toBe('below_detection');
    expect(zinc.rawValue).toBe('---');
    expect(zinc.displayValue).toBeNull();
    expect(zinc.ratio).toBeNull();
    expect(zinc.offScale).toBe('below-detection');
  });

  it('keeps a not-measured element visible and distinguishes it from below-detection', () => {
    const { rows: legacyRows } = analyse(legacy);
    const mercury = legacyRows.find((r) => r.symbol === 'Hg')!;
    expect(mercury.status).toBe('not_measured');
    expect(mercury.rawValue).toBe('n.u');
    expect(mercury.offScale).toBe('not-measured');
    expect(offScaleReasonText('not-measured')).not.toBe(offScaleReasonText('below-detection'));
  });

  it('shows a trace element with no sourced seawater value, and says why it is off the scale', () => {
    const iron = row('Fe');
    expect(iron.status).toBe('measured');
    expect(iron.displayValue).toBe(19.79);
    expect(iron.displayUnit).toBe('µg/L');
    expect(iron.referenceValue).toBeNull();
    expect(iron.offScale).toBe('no-seawater-reference');
  });

  it('shows carbonate hardness and salinity with their values, off the scale', () => {
    for (const symbol of ['KH', 'Sal']) {
      const r = row(symbol);
      expect(r.displayValue, symbol).not.toBeNull();
      expect(r.displayUnit, symbol).toMatch(/dKH|PSU/);
      expect(r.offScale, symbol).toBe('not-a-concentration');
    }
  });

  it('counts what is actually on the scale', () => {
    const { onScale } = analyse(report);
    // Ten majors have a sourced reference; two of them are below detection in no fixture,
    // so all ten land on the scale here.
    expect(onScale).toBe(10);
  });

  it('surfaces parser warnings rather than hiding them', () => {
    const { warnings } = analyse(legacy);
    expect(warnings.join(' ')).toContain('n.u');
  });

  it('adds a salinity warning when the sample is far from 35 PSU', () => {
    const far = { ...report, salinityPsu: 27 };
    expect(analyse(far).warnings.join(' ')).toMatch(/salinity/i);
    expect(analyse(report).warnings.join(' ')).not.toMatch(/salinity/i);
  });

  it('gives every off-scale reason a sentence', () => {
    for (const reason of ['not-measured', 'below-detection', 'no-seawater-reference', 'not-a-concentration'] as const) {
      expect(offScaleReasonText(reason)).toMatch(/\S/);
    }
  });
});

describe('normalisation to 35 PSU', () => {
  // ati-nsw-charge-208 was sampled at 33.65 PSU. Every major reads about 4% low for that
  // reason alone, which is the same fact repeated ten times and tells the reader nothing
  // they did not already know from the salinity line.
  const analysis = analyse(report);
  const row = (symbol: string) => analysis.rows.find((r) => r.symbol === symbol)!;

  it('is the default view when the report states a salinity', () => {
    expect(analysis.normalization.available).toBe(true);
    expect(analysis.normalization.salinityPsu).toBe(33.65);
    expect(analysis.normalization.factor).toBeCloseTo(35 / 33.65, 10);
    expect(analysis.defaultView).toBe('normalized');
    expect(analysis.normalization.reason).toBeNull();
  });

  it('removes the shared salinity offset from the majors', () => {
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    const asMeasured = CONSERVATIVE_ELEMENTS.map((s) => ratioFor(row(s), 'as-measured')!);
    const normalized = CONSERVATIVE_ELEMENTS.map((s) => ratioFor(row(s), 'normalized')!);

    // As measured, the set sits low together, pulled down by the salinity itself: nine of
    // the ten read under seawater and the average is near 33.65 / 35 = 0.961.
    expect(asMeasured.filter((r) => r < 1).length).toBe(9);
    expect(mean(asMeasured)).toBeCloseTo(0.93, 1);

    // Normalised, the set moves onto seawater. What is left is per-element rather than
    // the same fact — a slightly fresh tank — repeated ten times.
    expect(mean(normalized)).toBeCloseTo(0.97, 1);
    expect(Math.abs(mean(normalized) - 1)).toBeLessThan(Math.abs(mean(asMeasured) - 1));
  });

  it('rescales exactly by 35 over the measured salinity', () => {
    const calcium = row('Ca');
    expect(calcium.conservative).toBe(true);
    expect(calcium.normalizedValue).toBeCloseTo(407.8 * (35 / 33.65), 6);
    expect(valueFor(calcium, 'as-measured')).toBe(407.8);
    expect(valueFor(calcium, 'normalized')).toBeCloseTo(407.8 * (35 / 33.65), 6);
  });

  it('never rescales a nutrient, a pollutant, a trace element or KH', () => {
    for (const symbol of ['NO3', 'PO4', 'P', 'Hg', 'Pb', 'Al', 'Li', 'Fe', 'I', 'Ba', 'KH', 'Sal']) {
      const r = row(symbol);
      expect(r.conservative, symbol).toBe(false);
      expect(r.normalizedValue, symbol).toBeNull();
      expect(r.normalizedRatio, symbol).toBeNull();
      // Both views show the same number for these.
      expect(valueFor(r, 'normalized'), symbol).toBe(valueFor(r, 'as-measured'));
      expect(ratioFor(r, 'normalized'), symbol).toBe(ratioFor(r, 'as-measured'));
    }
  });

  it('treats exactly the ten Reference Composition solutes as conservative', () => {
    const conservative = analysis.rows.filter((r) => r.conservative).map((r) => r.symbol).sort();
    expect(conservative).toEqual([...CONSERVATIVE_ELEMENTS].sort());
  });

  it('falls back to the raw view, with a reason, when no salinity is reported', () => {
    const withoutSalinity = analyse({ ...report, salinityPsu: null });
    expect(withoutSalinity.defaultView).toBe('as-measured');
    expect(withoutSalinity.normalization.available).toBe(false);
    expect(withoutSalinity.normalization.reason).toMatch(/does not state a salinity/);
    for (const r of withoutSalinity.rows) {
      expect(r.conservative, r.symbol).toBe(false);
      expect(r.normalizedValue, r.symbol).toBeNull();
    }
  });

  it('leaves a report already at 35 PSU untouched', () => {
    const at35 = analyse({ ...report, salinityPsu: 35 });
    const calcium = at35.rows.find((r) => r.symbol === 'Ca')!;
    expect(calcium.normalizedValue).toBeCloseTo(calcium.displayValue!, 10);
  });
});

describe('the deviation scale', () => {
  it('puts natural seawater in the middle', () => {
    expect(scalePosition(1)).toBeCloseTo(0.5, 10);
  });

  it('runs from half to double, so real deviations are visible', () => {
    expect(scalePosition(SCALE_MIN_RATIO)).toBeCloseTo(0, 10);
    expect(scalePosition(SCALE_MAX_RATIO)).toBeCloseTo(1, 10);

    // The point of the narrow axis: a 4% deficit — the size of a real ATI reading on a
    // tank a little under 35 PSU — has to be a visible distance, not a rounding artefact.
    expect(Math.abs(scalePosition(0.96) - 0.5)).toBeGreaterThan(0.02);
  });

  it('is symmetric: half and double sit the same distance either side', () => {
    expect(0.5 - scalePosition(0.5)).toBeCloseTo(scalePosition(2) - 0.5, 10);
    expect(0.5 - scalePosition(0.8)).toBeCloseTo(scalePosition(1.25) - 0.5, 10);
  });

  it('pins a value beyond the axis and says it was pinned', () => {
    expect(scalePosition(0.0001)).toBe(0);
    expect(scalePosition(10000)).toBe(1);
    expect(isPinned(0.2)).toBe(true);
    expect(isPinned(5)).toBe(true);
    expect(isPinned(1)).toBe(false);
    expect(isPinned(0.8)).toBe(false);
  });

});

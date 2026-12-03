import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { describeFailure, parseUnit, toMicrogramsPerLitre, unitById } from './units';

describe('parseUnit', () => {
  it('recognises the three micro signs found in real PDFs', () => {
    // U+00B5 MICRO SIGN, U+03BC GREEK SMALL LETTER MU, and the ASCII fallback.
    expect(parseUnit('µg/l')?.id).toBe('ug/L');
    expect(parseUnit('μg/l')?.id).toBe('ug/L');
    expect(parseUnit('ug/l')?.id).toBe('ug/L');
  });

  it('is insensitive to case, spacing and the degree sign', () => {
    expect(parseUnit('MG/L')?.id).toBe('mg/L');
    expect(parseUnit(' mg / l ')?.id).toBe('mg/L');
    expect(parseUnit('°dKH')?.id).toBe('dKH');
    expect(parseUnit('dkh')?.id).toBe('dKH');
    expect(parseUnit('psu')?.id).toBe('PSU');
  });

  it('recognises the ratio units', () => {
    expect(parseUnit('ppm')?.id).toBe('ppm');
    expect(parseUnit('ppb')?.id).toBe('ppb');
    expect(parseUnit('ppt')?.id).toBe('ppt');
    expect(parseUnit('parts per million')?.id).toBe('ppm');
  });

  it('returns null rather than guessing', () => {
    expect(parseUnit('')).toBeNull();
    expect(parseUnit('   ')).toBeNull();
    expect(parseUnit('grains per gallon')).toBeNull();
    expect(parseUnit('mval/l')).toBeNull();
  });
});

describe('toMicrogramsPerLitre', () => {
  it('converts mass concentrations', () => {
    expect(toMicrogramsPerLitre(1, 'µg/l')).toEqual({ ok: true, valueUgL: 1 });
    expect(toMicrogramsPerLitre(1, 'mg/l')).toEqual({ ok: true, valueUgL: 1000 });
    expect(toMicrogramsPerLitre(1, 'g/l')).toEqual({ ok: true, valueUgL: 1_000_000 });
  });

  it('converts real ATI values', () => {
    // ati-nsw-charge-208: Magnesium 1271 mg/l, Lithium 182.1 µg/l
    expect(toMicrogramsPerLitre(1271, 'mg/l')).toEqual({ ok: true, valueUgL: 1_271_000 });
    expect(toMicrogramsPerLitre(182.1, 'µg/l')).toEqual({ ok: true, valueUgL: 182.1 });
  });

  it('treats ppm as mg/L and ppb as µg/L, per the documented assumption', () => {
    expect(toMicrogramsPerLitre(420, 'ppm')).toEqual({ ok: true, valueUgL: 420_000 });
    expect(toMicrogramsPerLitre(8.2, 'ppb')).toEqual({ ok: true, valueUgL: 8.2 });
  });

  it('refuses ppt unless the caller says which ppt it is', () => {
    const refused = toMicrogramsPerLitre(35, 'ppt');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toBe('ambiguous-unit');

    expect(toMicrogramsPerLitre(35, 'ppt', { pptMeaning: 'thousand' }))
      .toEqual({ ok: true, valueUgL: 35_000_000 });
    expect(toMicrogramsPerLitre(35, 'ppt', { pptMeaning: 'trillion' }))
      .toEqual({ ok: true, valueUgL: 0.035 });
  });

  it('converts mmol/L only with a molar mass', () => {
    const missing = toMicrogramsPerLitre(10, 'mmol/l');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.reason).toBe('missing-molar-mass');

    // 10 mmol/L of calcium (40.078 g/mol) = 400.78 mg/L = 400 780 µg/L
    const result = toMicrogramsPerLitre(10, 'mmol/l', { molarMass: 40.078 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.valueUgL).toBeCloseTo(400_780, 6);
  });

  it('refuses °dKH and PSU instead of inventing a concentration', () => {
    for (const unit of ['°dKH', 'PSU']) {
      const result = toMicrogramsPerLitre(7.43, unit);
      expect(result.ok, unit).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe('not-convertible');
        expect(describeFailure(result)).toMatch(/titration|salinity/);
      }
    }
  });

  it('refuses an unknown unit', () => {
    const result = toMicrogramsPerLitre(1, 'furlongs per fortnight');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('unknown-unit');
  });

  it('refuses a non-finite value', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const result = toMicrogramsPerLitre(bad, 'mg/l');
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('not-a-number');
    }
  });

  it('never returns a value together with a failure', () => {
    const result = toMicrogramsPerLitre(35, 'PSU');
    expect(result).not.toHaveProperty('valueUgL');
  });
});

describe('display units', () => {
  it('prints the canonical form, not the input spelling', () => {
    expect(parseUnit('ug/l')?.display).toBe('µg/L');
    expect(parseUnit('MG/L')?.display).toBe('mg/L');
    expect(unitById('dKH').display).toBe('°dKH');
  });
});

describe('every unit ATI emits is recognised', () => {
  it('covers the whole captured catalogue', () => {
    const catalogue = JSON.parse(
      readFileSync('fixtures/real/ati-web/_element-catalogue.json', 'utf8')
    ) as Array<{ symbol: string; unit: string }>;

    const seen = new Set(catalogue.map((entry) => entry.unit));
    expect(seen.size).toBeGreaterThan(0);
    for (const unit of seen) {
      expect(parseUnit(unit), `ATI unit ${JSON.stringify(unit)}`).not.toBeNull();
    }
    // Documented in PROVENANCE.md: ATI emits these four and nothing else.
    expect([...seen].sort()).toEqual(['mg/l', 'µg/l', '°dKH', 'PSU'].sort());
  });
});

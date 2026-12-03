import { describe, expect, it } from 'vitest';
import {
  absentLabs,
  claimKinds,
  claimSymbols,
  claimsFor,
  comparisonTable,
  density,
  internalConflicts,
  labRange,
  labsWithRanges,
  nswSources,
  nswValue,
  salinityWarning,
  unsourcedElements,
} from './reference';
import { CANONICAL_ELEMENTS, bySymbol } from './canonical';

describe('natural seawater reference', () => {
  it('cites a source for every value it publishes', () => {
    const sources = nswSources();
    for (const element of CANONICAL_ELEMENTS) {
      const value = nswValue(element.symbol);
      if (!value) continue;
      expect(sources[value.source], element.symbol).toBeDefined();
      expect(value.derivation, element.symbol).toMatch(/\S/);
      expect(value.measuredAs.length, element.symbol).toBeGreaterThan(0);
    }
  });

  it('covers exactly the major elements, and says so for the rest', () => {
    const sourced = CANONICAL_ELEMENTS.filter((e) => nswValue(e.symbol) !== null).map((e) => e.symbol);
    expect(sourced.sort()).toEqual(['B', 'Br', 'Ca', 'Cl', 'F', 'K', 'Mg', 'Na', 'S', 'Sr']);

    // Everything a lab reports but seawater composition does not define must be listed,
    // not silently missing.
    const unsourced = unsourcedElements();
    expect(unsourced).toContain('Zn');
    expect(unsourced).toContain('Fe');
    expect(unsourced).toContain('I');
    for (const symbol of unsourced) expect(nswValue(symbol)).toBeNull();
  });

  it('reproduces the Reference Composition to the digits of the source', () => {
    // Recomputed from Table D.3 mass fractions × 35.16504 g/kg.
    const expected: Record<string, number> = {
      Na: 10781.5, Mg: 1283.72, Ca: 412.084, K: 399.104, Sr: 7.94725,
      Cl: 19352.7, Br: 67.2845, F: 1.2977, S: 905.221, B: 4.48722,
    };
    for (const [symbol, value] of Object.entries(expected)) {
      expect(nswValue(symbol)!.valueMgPerKg, symbol).toBe(value);
    }
  });

  it('keeps the sourced mg/kg value and derives mg/L from it', () => {
    const factor = density().kgPerLitre;
    for (const element of CANONICAL_ELEMENTS) {
      const value = nswValue(element.symbol);
      if (!value) continue;
      expect(value.unit).toBe('mg/kg');
      expect(value.valueMgPerLitre / value.valueMgPerKg, element.symbol).toBeCloseTo(factor, 4);
    }
  });
});

describe('density', () => {
  it('comes from the equation of state and states its conditions', () => {
    const d = density();
    expect(d.provenance).toBe('computed');
    expect(d.computedWith).toMatch(/TEOS-10/);
    expect(d.referenceSalinityPsu).toBe(35);
    expect(d.referenceSalinityGPerKg).toBe(35.16504);
    expect(d.referenceTemperatureC).toBe(25);
    expect(d.referencePressureDbar).toBe(0);
    expect(d.kgPerLitre).toBeCloseTo(1.0233436, 7);
  });

  it('records why that temperature, and that no lab states its own', () => {
    const d = density();
    expect(d.whyThisTemperature).toMatch(/0\.139%/);
    expect(d.uncertaintyPercent).toBeGreaterThan(0);
    expect(d.uncertaintyReason).toMatch(/No laboratory states the temperature/);
  });

  it('sits between the published TEOS-10 worked examples that bracket it', () => {
    // gsw_rho_t_exact publishes 1021.8402 kg/m³ at SA 34.7118 g/kg / 28.79 °C and
    // 1024.4277 at SA 35.0256 g/kg / 22.81 °C. A density at SA 35.165 g/kg / 25 °C must
    // lie between them, with no allowance needed now that it is computed rather than
    // fitted.
    const { kgPerLitre } = density();
    expect(kgPerLitre).toBeGreaterThan(1.0218402);
    expect(kgPerLitre).toBeLessThan(1.0244277);
  });

  it("keeps ATI's setpoints as a watchdog on the physical value, not as its source", () => {
    const check = density().crossCheckAgainstAti;
    expect(check.value).toBeGreaterThan(1.0);
    expect(Math.abs(check.driftPercent)).toBeLessThan(check.tolerancePercent);
    expect(check.withinTolerance).toBe(true);
    expect(check.note).toMatch(/watchdog, not a source|circular/i);
  });

  it('warns when a sample sits far from the salinity the reference is defined at', () => {
    expect(salinityWarning(35)).toBeNull();
    expect(salinityWarning(33.65)).toBeNull();
    expect(salinityWarning(null)).toBeNull();

    const warning = salinityWarning(28);
    expect(warning).toMatch(/28\.00 PSU/);
    expect(warning).toMatch(/approximate/);
  });

  it('applied to the reference, reproduces ATI major-element setpoints', () => {
    // Not a claim about ATI — a check that the unit conversion is the right size.
    for (const [symbol, atiSetpoint] of [['Ca', 421], ['Cl', 19800], ['K', 408]] as const) {
      const perLitre = nswValue(symbol)!.valueMgPerLitre;
      expect(Math.abs(perLitre / atiSetpoint - 1), symbol).toBeLessThan(0.005);
    }
  });

  it('recovers sulfur and boron from their compounds, not from a remembered number', () => {
    expect(nswValue('S')!.measuredAs).toEqual(['SO42-']);
    expect(nswValue('B')!.measuredAs).toEqual(['B(OH)4-', 'B(OH)3']);
  });
});

describe('lab ranges', () => {
  it('only lists labs that actually publish thresholds', () => {
    expect(labsWithRanges().sort()).toEqual(['ati', 'faunamarin', 'triton']);
    const absent = absentLabs();
    for (const lab of ['oceamo', 'icpanalysis', 'reeflabs']) {
      expect(absent[lab], lab).toMatch(/\S/);
    }
    // A lab is in one list or the other, never both.
    for (const lab of labsWithRanges()) expect(absent[lab], lab).toBeUndefined();
  });

  it('carries ATI setpoints as ATI publishes them', () => {
    expect(labRange('Ca', 'ati')).toMatchObject({ unit: 'mg/l', setpoint: 421 });
    expect(labRange('Mg', 'ati')).toMatchObject({ unit: 'mg/l', setpoint: 1315 });
    expect(labRange('Sal', 'ati')).toMatchObject({ unit: 'PSU', setpoint: 35 });
    expect(labRange('KH', 'ati')).toMatchObject({ unit: '°dKH', setpoint: 7.5 });
  });

  it('keeps band edges ordered where they are published', () => {
    for (const element of CANONICAL_ELEMENTS) {
      const range = labRange(element.symbol, 'ati');
      if (!range || range.setpoint == null) continue;
      if (range.low != null) expect(range.low, element.symbol).toBeLessThanOrEqual(range.setpoint);
      if (range.veryLow != null && range.low != null) {
        expect(range.veryLow, element.symbol).toBeLessThanOrEqual(range.low);
      }
      if (range.high != null) expect(range.high, element.symbol).toBeGreaterThanOrEqual(range.setpoint);
      if (range.veryHigh != null && range.high != null) {
        expect(range.veryHigh, element.symbol).toBeGreaterThanOrEqual(range.high);
      }
    }
  });

  it('drops the negative low edges ATI publishes on near-zero pollutants', () => {
    // ATI ships ref_value_low_1 = -20 on mercury, whose setpoint is 0. A negative
    // concentration is not a threshold, so it is absent rather than converted.
    expect(labRange('Hg', 'ati')!.low).toBeNull();
    expect(labRange('Hg', 'ati')!.veryLow).toBeNull();
    // Where the edge is a real concentration it is kept.
    expect(labRange('Ca', 'ati')!.low).toBe(395);
    expect(labRange('Ca', 'ati')!.veryLow).toBe(360);
  });

  it('uses the same units as the registry', () => {
    for (const element of CANONICAL_ELEMENTS) {
      const range = labRange(element.symbol, 'ati');
      if (!range) continue;
      expect(range.unit, element.symbol).toBe(
        element.displayUnit.display === '°dKH' ? '°dKH'
          : element.displayUnit.display === 'PSU' ? 'PSU'
          : element.displayUnit.display === 'mg/L' ? 'mg/l'
          : 'µg/l'
      );
    }
  });
});

describe('competing claims', () => {
  const claims = (symbol: string) => claimsFor(symbol);

  it('keeps every published figure instead of choosing between them', () => {
    // Triton publishes two calcium figures. They are not in conflict: one is a
    // recommended range for a tank, the other is Triton's stated natural seawater.
    const calcium = claims('Ca').filter((c) => c.lab === 'triton');
    expect(calcium).toHaveLength(2);
    expect(calcium.map((c) => c.kind).sort()).toEqual(['recommended-range', 'stated-natural-seawater']);
  });

  it('types every claim with a kind the file documents', () => {
    for (const symbol of claimSymbols()) {
      for (const claim of claims(symbol)) {
        expect(claimKinds()[claim.kind], `${symbol} ${claim.lab} ${claim.kind}`).toMatch(/\S/);
      }
    }
  });

  it('gives every claim a directly-read source with a date and a quote', () => {
    for (const symbol of claimSymbols()) {
      for (const claim of claims(symbol)) {
        expect(claim.source.url, symbol).toMatch(/^https?:\/\//);
        expect(claim.source.retrieved, symbol).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(claim.source.readDirectly, symbol).toBe(true);
        expect(claim.quote, symbol).toMatch(/\S/);
      }
    }
  });

  it('carries a value or an interval, never neither', () => {
    for (const symbol of claimSymbols()) {
      for (const claim of claims(symbol)) {
        const hasValue = typeof claim.value === 'number';
        const hasInterval = typeof claim.min === 'number' || typeof claim.max === 'number';
        expect(hasValue || hasInterval, `${symbol} ${claim.lab}`).toBe(true);
        expect(claim.unit, `${symbol} ${claim.lab}`).toMatch(/\S/);
      }
    }
  });

  it('flags an inferred species mapping rather than applying it silently', () => {
    const sulphur = claims('S').find((c) => c.lab === 'triton')!;
    expect(sulphur.labelledAs).toBe('Sulphate');
    expect(sulphur.canonicalSpecies).toBe('S');
    expect(sulphur.speciesInferred).toBe(true);
    expect(sulphur.speciesNote).toMatch(/2712|factor of three/);
  });

  it('records a one-sided limit as a ceiling, not as a target', () => {
    const iron = claims('Fe').find((c) => c.lab === 'triton')!;
    expect(iron.kind).toBe('ceiling');
    expect(iron.value).toBe(1);
    expect(iron.min).toBeUndefined();
  });

  it('reports a real internal conflict only when two claims share a kind and disagree', () => {
    // None today. The check exists so one cannot appear unnoticed.
    for (const conflict of internalConflicts()) {
      const kinds = new Set(conflict.claims.map((c) => c.kind));
      expect(kinds.size, `${conflict.lab} ${conflict.symbol}`).toBe(1);
    }
  });
});

describe('comparison table', () => {
  it('gives one row per parameter with seawater beside every lab', () => {
    const rows = comparisonTable();
    expect(rows.length).toBe(CANONICAL_ELEMENTS.length);

    const calcium = rows.find((row) => row.symbol === 'Ca')!;
    expect(calcium.nswMgPerKg).toBe(412.084);
    expect(calcium.labs.ati?.setpoint).toBe(421);

    const zinc = rows.find((row) => row.symbol === 'Zn')!;
    expect(zinc.nswMgPerKg).toBeNull();
    expect(zinc.labs.ati?.setpoint).toBe(2);
  });

  it("shows ATI's major-element setpoints as the Reference Composition per litre", () => {
    // Not an assumption baked into the data — a check on it. Dividing ATI's setpoint by
    // the mass-fraction value gives a constant close to seawater density, which is what
    // you would expect if ATI publishes the same composition expressed per litre.
    const ratios: number[] = [];
    for (const symbol of ['Na', 'Mg', 'Ca', 'K', 'Sr', 'Cl', 'F']) {
      const nsw = nswValue(symbol)!.valueMgPerKg;
      const ati = labRange(symbol, 'ati')!.setpoint!;
      ratios.push(ati / nsw);
    }
    for (const ratio of ratios) {
      expect(ratio).toBeGreaterThan(1.0);
      expect(ratio).toBeLessThan(1.05);
    }
    const spread = Math.max(...ratios) - Math.min(...ratios);
    expect(spread).toBeLessThan(0.03);
  });

  it('is sorted and free of unknown symbols', () => {
    const rows = comparisonTable();
    const symbols = rows.map((row) => row.symbol);
    expect(symbols).toEqual([...symbols].sort());
    for (const symbol of symbols) expect(bySymbol(symbol), symbol).not.toBeNull();
  });
});

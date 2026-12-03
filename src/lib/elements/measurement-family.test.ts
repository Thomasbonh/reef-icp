import { describe, expect, it } from 'vitest';
import { CANONICAL_ELEMENTS, bySymbol } from './canonical';
import {
  acceptsIcpDispersion,
  dispersionExclusionReason,
  familyEvidenceFor,
  familyOf,
} from './measurement-family';

describe('measurement family assignment', () => {
  it('defaults to unknown, and never assigns a family without a source', () => {
    for (const element of CANONICAL_ELEMENTS) {
      if (element.measurementFamily === 'unknown') continue;
      const evidence = element.measurementFamilySource;
      expect(evidence, element.symbol).toBeDefined();
      expect(evidence!.url, element.symbol).toMatch(/^https:\/\//);
      expect(evidence!.retrieved, element.symbol).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(evidence!.quote.trim(), element.symbol).not.toBe('');
    }
  });

  it('leaves a large share unknown, because the labs do not document methods', () => {
    // Not a target to be optimised down. If this ever falls to zero it means someone
    // started guessing.
    const unknown = CANONICAL_ELEMENTS.filter((e) => e.measurementFamily === 'unknown');
    expect(unknown.length).toBeGreaterThan(0);
  });

  it('classifies the parameters that started this: KH and salinity are not ICP', () => {
    expect(bySymbol('KH')?.measurementFamily).toBe('titration');
    expect(bySymbol('Sal')?.measurementFamily).toBe('physical');
    expect(acceptsIcpDispersion('KH')).toBe(false);
    expect(acceptsIcpDispersion('Sal')).toBe(false);
  });

  it('records phosphate as photometric and nitrate as chromatographic, per the source', () => {
    // Nitrate is NOT colorimetric at the one lab that documents it — it is on the ion
    // chromatograph. Assigning it by expectation rather than by source would have been wrong.
    expect(bySymbol('PO4')?.measurementFamily).toBe('colorimetric-or-other');
    expect(bySymbol('NO3')?.measurementFamily).toBe('ion-chromatography');
  });

  it('resolves the parameters the product page filed under two instruments', () => {
    // The product page listed Ca, Mg and K under both ICP-MS and IC, so they were held at
    // `unknown`. The 2023 dataset states one method on each parameter's own page, and it
    // supersedes: they are cation IC.
    for (const symbol of ['Ca', 'Mg', 'K', 'Na']) {
      expect(familyOf(symbol), symbol).toBe('ion-chromatography');
      expect(familyEvidenceFor(symbol)?.quote, symbol).toMatch(/Cation IC/);
    }
    for (const symbol of ['Ca', 'Mg', 'K']) {
      expect(familyEvidenceFor(symbol)?.supersedes, symbol).toBeTruthy();
    }
  });

  it('treats unknown as firmly excluded from dispersion talk as titration is', () => {
    // Not knowing the method is not permission to assume the usual one. Silver is not in
    // any Oceamo method list, so it stays unknown and stays out.
    expect(acceptsIcpDispersion('Ag')).toBe(false);
    expect(dispersionExclusionReason('Ag')).toMatch(/no laboratory documents/);
    expect(dispersionExclusionReason('KH')).toMatch(/titrated/);
    expect(dispersionExclusionReason('Cl')).toMatch(/ion chromatography/);
  });

  it('gives every excluded parameter a stateable reason, and included ones none', () => {
    for (const element of CANONICAL_ELEMENTS) {
      const reason = dispersionExclusionReason(element.symbol);
      if (element.measurementFamily === 'icp') expect(reason, element.symbol).toBeNull();
      else expect(reason, element.symbol).toBeTruthy();
    }
  });

  it('agrees with the registry field for every symbol', () => {
    for (const element of CANONICAL_ELEMENTS) {
      expect(familyOf(element.symbol), element.symbol).toBe(element.measurementFamily);
    }
  });
});

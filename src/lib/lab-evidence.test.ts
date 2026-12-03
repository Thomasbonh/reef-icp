import { describe, expect, it } from 'vitest';
import { EVIDENCE_POLICY, LAB_EVIDENCE } from './lab-evidence';

describe('the public evidence contract', () => {
  it('forbids every route that previously created a cross-lab verdict', () => {
    expect(EVIDENCE_POLICY).toMatchObject({
      sameLaboratoryOnly: true,
      exactPublishedLevelOnly: true,
      interpolatePrecision: false,
      extrapolatePrecision: false,
      borrowedThresholds: false,
      dosingAdvice: false,
    });
  });

  it('describes all four researched laboratories without claiming unsupported coverage', () => {
    expect(LAB_EVIDENCE.map((entry) => entry.lab).sort()).toEqual([
      'ati',
      'faunamarin',
      'oceamo',
      'triton',
    ]);
    for (const entry of LAB_EVIDENCE) {
      expect(entry.sources.length, entry.lab).toBeGreaterThan(0);
      for (const source of entry.sources) {
        expect(source.url, entry.lab).toMatch(/^https:\/\//);
        expect(source.retrieved, entry.lab).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it('makes the non-transfer of Oceamo precision explicit', () => {
    const oceamo = LAB_EVIDENCE.find((entry) => entry.lab === 'oceamo')!;
    const ati = LAB_EVIDENCE.find((entry) => entry.lab === 'ati')!;
    expect(oceamo.readerUse).toMatch(/Never applied to ATI/);
    expect(oceamo.readerUse).toMatch(/exact published level only/);
    expect(ati.precisionEvidence).toMatch(/No ATI-specific/);
    expect(ati.readerUse).toMatch(/no resolution verdict/);
  });
});

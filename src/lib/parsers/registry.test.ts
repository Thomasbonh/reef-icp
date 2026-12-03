import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { detectLab, identifyUnsupportedLab, parseReport, supportedLabs } from './registry';

const ati = readFileSync('fixtures/real/ati/ati-nsw-charge-208.txt', 'utf8');
const oceamo = readFileSync('fixtures/real/oceamo/oceamo-icpms-pielach-freshwater.txt', 'utf8');
const faunamarin = readFileSync('fixtures/real/faunamarin/faunamarin-analysis-120-salt.txt', 'utf8');

describe('registry', () => {
  it('only claims the labs that have a parser proven against a real fixture', () => {
    expect(supportedLabs()).toEqual(['ati']);
  });

  it('identifies ATI', () => {
    expect(detectLab(ati)).toEqual({ ok: true, lab: 'ati' });
  });

  it('refuses a report from a lab it cannot read, instead of guessing', () => {
    for (const [name, text] of [['oceamo', oceamo], ['faunamarin', faunamarin], ['empty', '']] as const) {
      const result = detectLab(text);
      expect(result.ok, name).toBe(false);
      if (!result.ok) expect(result.reason).toBe('no-lab-matched');
    }
  });

  it('parses through to reports', () => {
    const result = parseReport(ati);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.lab).toBe('ati');
      expect(result.reports).toHaveLength(1);
      expect(result.reports[0].measurements).toHaveLength(43);
    }
  });

  it('returns the detection failure as a result, not an exception', () => {
    const result = parseReport(oceamo);
    expect(result.ok).toBe(false);
    if (!result.ok && result.reason !== 'unusable-report') expect(result.candidates).toEqual([]);
  });

  it('refuses an ATI-shaped partial report instead of returning a partial table', () => {
    let index = -1;
    for (let i = 0; i < 4; i++) index = ati.indexOf('Idealwert:', index + 1);
    const truncated = `ATI Aquaristik\n${ati.slice(0, index + 30)}`;
    const result = parseReport(truncated);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('unusable-report');
      if (result.reason === 'unusable-report') expect(result.detail).toMatch(/not usable/);
    }
  });
});

describe('naming an unsupported laboratory', () => {
  it('names the ones there is a real fixture for', () => {
    expect(identifyUnsupportedLab(oceamo)).toBe('Oceamo');
    expect(identifyUnsupportedLab(faunamarin)).toBe('Fauna Marin');
  });

  it('stays silent rather than guessing', () => {
    expect(identifyUnsupportedLab('a shopping list')).toBeNull();
    expect(identifyUnsupportedLab('')).toBeNull();
    // No Triton report has ever been seen, so no Triton signature exists to match on.
    expect(identifyUnsupportedLab('some document mentioning nothing in particular')).toBeNull();
  });

  it('does not fire on a report that is actually supported', () => {
    expect(identifyUnsupportedLab(ati)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { MINIMUM_MEASUREMENTS, detect, parse } from './ati';

const DIR = 'fixtures/real/ati';

/** The fixtures with a hand transcription. These are the only ones that say what is correct. */
const validated = readdirSync(DIR)
  .filter((f) => f.endsWith('.expected.json'))
  .map((f) => f.replace('.expected.json', ''))
  .sort();

/**
 * The fixtures are the committed `.txt` extractions, in which the account holder's name
 * is redacted. Only the two PDFs that `sources/pdf.test.ts` needs are committed — see
 * fixtures/PROVENANCE.md — so counting `.pdf` here would count the wrong thing.
 */
const allFixtures = readdirSync(DIR)
  .filter((f) => f.endsWith('.txt'))
  .map((f) => f.replace('.txt', ''))
  .sort();

const textOf = (name: string) => readFileSync(`${DIR}/${name}.txt`, 'utf8');
const expectedOf = (name: string) => JSON.parse(readFileSync(`${DIR}/${name}.expected.json`, 'utf8'));

describe('fixture coverage', () => {
  it('has 11 real fixtures, one hand transcription per report generation', () => {
    expect(allFixtures.length).toBe(11);
    expect(validated).toEqual(['ati-absolute-ocean-charge-5', 'ati-nsw-charge-208']);
  });

  it('parses every fixture, transcribed or not', () => {
    for (const name of allFixtures) {
      const reports = parse(textOf(name));
      expect(reports, name).toHaveLength(1);
      expect(reports[0].usable, name).toBe(true);
      expect(reports[0].measurements.length, name).toBe(43);
    }
  });
});

describe('detect', () => {
  it('recognises every ATI fixture', () => {
    for (const name of allFixtures) expect(detect(textOf(name)), name).toBe(true);
  });

  it('does not claim another lab', () => {
    expect(detect(readFileSync('fixtures/real/oceamo/oceamo-icpms-pielach-freshwater.txt', 'utf8'))).toBe(false);
    expect(detect(readFileSync('fixtures/real/faunamarin/faunamarin-analysis-120-salt.txt', 'utf8'))).toBe(false);
    expect(detect('')).toBe(false);
  });
});

describe.each(validated)('%s (hand transcribed)', (name) => {
  const expected = expectedOf(name);
  const reports = parse(textOf(name));

  it('returns the expected number of reports', () => {
    expect(reports.length).toBe(expected.reports.length);
  });

  it('reads the header', () => {
    const [report] = reports;
    const [want] = expected.reports;
    expect(report.lab).toBe(want.lab ?? 'ati');
    expect(report.submissionId).toBe(want.submissionId);
    expect(report.reportId).toBe(want.reportId);
    expect(report.sampleDate).toBe(want.sampleDate);
    expect(report.salinityPsu).toBe(want.salinityPsu);
    expect(report.waterType).toBe(want.waterType);
  });

  it('matches the transcription, measurement for measurement', () => {
    expect(reports[0].measurements).toEqual(expected.reports[0].measurements);
  });

  it('produces exactly the expected warnings', () => {
    expect(reports[0].parseWarnings).toEqual(expected.reports[0].parseWarnings);
  });
});

describe.each(allFixtures)('%s (invariants)', (name) => {
  const [report] = parse(textOf(name));

  it('never turns a non-numeric marker into a number', () => {
    for (const measurement of report.measurements) {
      if (measurement.status !== 'measured') {
        expect(measurement.valueUgL, `${name} ${measurement.element}`).toBeNull();
      }
    }
  });

  it('never emits a measurement without a unit', () => {
    for (const measurement of report.measurements) {
      expect(measurement.rawUnit, `${name} ${measurement.element}`).toMatch(/\S/);
    }
  });

  it('gives every measurement one of the three states', () => {
    for (const measurement of report.measurements) {
      expect(['measured', 'below_detection', 'not_measured'], `${name} ${measurement.element}`).toContain(
        measurement.status
      );
    }
  });

  it('reads well above the usability floor', () => {
    expect(report.measurements.length).toBeGreaterThan(MINIMUM_MEASUREMENTS);
  });
});

/**
 * Trap-by-trap checks. Each of these is the failure mode SPEC.md warns about, exercised
 * against a real file wherever a real file shows it.
 */
describe('traps', () => {
  it('#1 units: converts mg/l and micrograms per litre, and refuses dKH and PSU', () => {
    const [report] = parse(textOf('ati-nsw-charge-208'));
    const by = (symbol: string) => report.measurements.find((m) => m.element === symbol)!;
    expect(by('Mg')).toMatchObject({ rawUnit: 'mg/l', valueUgL: 1_271_000 });
    expect(by('Li')).toMatchObject({ valueUgL: 182.1 });
    expect(by('KH')).toMatchObject({ valueUgL: null });
    expect(by('Sal')).toMatchObject({ rawUnit: 'PSU', valueUgL: null });
  });

  it('#2 below detection: n.n and --- are flagged, never zeroed, never dropped', () => {
    const table = parse(textOf('ati-absolute-ocean-charge-5'))[0];
    const card = parse(textOf('ati-nsw-charge-208'))[0];

    const zincTable = table.measurements.find((m) => m.element === 'Zn')!;
    expect(zincTable).toMatchObject({ rawValue: 'n.n', valueUgL: null, status: 'below_detection' });

    const zincCard = card.measurements.find((m) => m.element === 'Zn')!;
    expect(zincCard).toMatchObject({ rawValue: '---', valueUgL: null, status: 'below_detection' });

    for (const report of [table, card]) {
      expect(report.measurements.some((m) => m.valueUgL === 0)).toBe(false);
      expect(report.measurements.length).toBe(43);
    }
  });

  it('#2 the undocumented n.u marker is not_measured, not below_detection', () => {
    const [report] = parse(textOf('ati-absolute-ocean-charge-2'));
    const mercury = report.measurements.find((m) => m.element === 'Hg')!;
    expect(mercury).toMatchObject({ rawValue: 'n.u', valueUgL: null, status: 'not_measured' });

    // The same report distinguishes the two states: Zn carries a number, Hg does not.
    expect(report.measurements.find((m) => m.element === 'Zn')!.status).toBe('measured');
    expect(report.parseWarnings.join(' ')).toContain('n.u');
    expect(report.measurements.filter((m) => m.status === 'not_measured').length).toBe(19);
  });

  it('#3 separator: the dosing block does not poison the measurement region', () => {
    // The whole file is `mixed` because `Dosierung 0,10 ml` sits below the measurements.
    // Scoped to the region the parser reads, the answer is a point, so 419.3 must be
    // 419.3 mg/l and not 4193 or 4.193.
    const [report] = parse(textOf('ati-absolute-ocean-charge-5'));
    expect(report.measurements.find((m) => m.element === 'Ca')!.valueUgL).toBe(419_300);
    expect(report.parseWarnings).toEqual([]);
  });

  it('#4 an RO/DI section would be reported, not silently half-parsed', () => {
    const text = textOf('ati-nsw-charge-208').replace('Basiswerte', 'Auswertung Osmosewasser\nBasiswerte');
    const [report] = parse(text);
    expect(report.parseWarnings.join(' ')).toContain('RO/DI');
  });

  it('#5 an unknown parameter label is warned about, not ignored', () => {
    const original = textOf('ati-absolute-ocean-charge-5');
    const molybdenum = /^Molybd\S+ 10\.27/m.exec(original)![0];
    const [report] = parse(original.replace(molybdenum, 'Unobtainium 10.27'));
    expect(report.parseWarnings.join(' ')).toContain('Unobtainium');
    expect(report.measurements.some((m) => m.element === 'Mo')).toBe(false);
  });

  it('#6 salinity is captured and left alone', () => {
    for (const name of allFixtures) {
      const [report] = parse(textOf(name));
      const salinity = report.measurements.find((m) => m.element === 'Sal')!;
      expect(salinity, name).toBeDefined();
      expect(report.salinityPsu, name).toBeGreaterThan(30);
      expect(report.salinityPsu, name).toBeLessThan(40);
      // It is stored, never converted and never used to rescale anything.
      expect(salinity.valueUgL, name).toBeNull();
    }
  });

  it('#7 a document that is ATI but neither layout fails loudly', () => {
    const [report] = parse('ATI Aquaristik\nsome text that is not a report');
    expect(report.usable).toBe(false);
    expect(report.measurements).toEqual([]);
    expect(report.parseWarnings.join(' ')).toMatch(/neither known layout/);
  });

  it('#7 a truncated report is called unusable rather than shown', () => {
    // Keep the layout recognisable but cut after the fourth card, so the parser succeeds
    // at reading a handful of parameters and has to judge that handful insufficient.
    const text = textOf('ati-nsw-charge-208');
    let index = -1;
    for (let i = 0; i < 4; i++) index = text.indexOf('Idealwert:', index + 1);
    const [report] = parse(text.slice(0, index + 30));

    expect(report.measurements.length).toBeGreaterThan(0);
    expect(report.measurements.length).toBeLessThan(MINIMUM_MEASUREMENTS);
    expect(report.usable).toBe(false);
    expect(report.parseWarnings.join(' ')).toMatch(/not usable/);
  });
});

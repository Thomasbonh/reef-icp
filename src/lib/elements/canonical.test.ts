import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CANONICAL_ELEMENTS,
  bySymbol,
  detectionLimit,
  normaliseLabel,
  resolveElement,
} from './canonical';
import { toMicrogramsPerLitre } from './units';

describe('registry shape', () => {
  it('covers every parameter ATI publishes', () => {
    const catalogue = JSON.parse(
      readFileSync('fixtures/real/ati-web/_element-catalogue.json', 'utf8')
    ) as Array<{ symbol: string }>;
    expect(CANONICAL_ELEMENTS.length).toBe(catalogue.length);
  });

  it('gives every parameter a unit', () => {
    for (const element of CANONICAL_ELEMENTS) {
      expect(element.displayUnit, element.symbol).toBeTruthy();
      expect(element.displayUnit.display).toMatch(/\S/);
    }
  });

  it('marks °dKH and PSU parameters as non-convertible, everything else as convertible', () => {
    expect(bySymbol('KH')?.convertible).toBe(false);
    expect(bySymbol('Sal')?.convertible).toBe(false);
    for (const element of CANONICAL_ELEMENTS) {
      if (element.kind === 'physical') expect(element.convertible, element.symbol).toBe(false);
      else expect(element.convertible, element.symbol).toBe(true);
    }
  });

  it('has no alias that resolves to two different parameters', () => {
    for (const element of CANONICAL_ELEMENTS) {
      for (const alias of element.aliases) {
        const resolved = resolveElement(alias.label);
        expect(resolved, `${element.symbol} ← ${alias.label}`).not.toBeNull();
        expect(resolved!.symbol, `${element.symbol} ← ${alias.label}`).toBe(element.symbol);
      }
    }
  });

  it('carries a molar mass for every convertible parameter', () => {
    for (const element of CANONICAL_ELEMENTS) {
      if (!element.convertible) continue;
      expect(element.molarMass, element.symbol).toBeTypeOf('number');
      expect(element.molarMass!, element.symbol).toBeGreaterThan(0);
    }
  });
});

describe('multilingual resolution', () => {
  it('resolves the same parameter from German, English and French', () => {
    expect(resolveElement('Karbonathärte')?.symbol).toBe('KH');
    expect(resolveElement('Carbonate hardness')?.symbol).toBe('KH');
    expect(resolveElement('Dureté carbonatée')?.symbol).toBe('KH');

    expect(resolveElement('Kalium')?.symbol).toBe('K');
    expect(resolveElement('Potassium')?.symbol).toBe('K');

    expect(resolveElement('Quecksilber')?.symbol).toBe('Hg');
    expect(resolveElement('Mercury')?.symbol).toBe('Hg');
    expect(resolveElement('Mercure')?.symbol).toBe('Hg');
  });

  it('resolves the German labels of every ATI PDF section heading element', () => {
    // Straight off ati-nsw-charge-208.txt.
    const fromPdf: Array<[string, string]> = [
      ['Salinität', 'Sal'], ['Karbonathärte', 'KH'], ['Chlorid', 'Cl'], ['Natrium', 'Na'],
      ['Magnesium', 'Mg'], ['Schwefel', 'S'], ['Calcium', 'Ca'], ['Kalium', 'K'],
      ['Brom', 'Br'], ['Strontium', 'Sr'], ['Bor', 'B'], ['Fluorid', 'F'],
      ['Lithium', 'Li'], ['Silicium', 'Si'], ['Jod', 'I'], ['Barium', 'Ba'],
      ['Molybdän', 'Mo'], ['Nickel', 'Ni'], ['Mangan', 'Mn'], ['Arsen', 'As'],
      ['Beryllium', 'Be'], ['Chrom', 'Cr'], ['Cobalt', 'Co'], ['Eisen', 'Fe'],
      ['Kupfer', 'Cu'], ['Selen', 'Se'], ['Silber', 'Ag'], ['Vanadium', 'V'],
      ['Zink', 'Zn'], ['Zinn', 'Sn'], ['Nitrat', 'NO3'], ['Phosphor', 'P'],
      ['Phosphat', 'PO4'], ['Aluminium', 'Al'], ['Antimon', 'Sb'], ['Bismut', 'Bi'],
      ['Blei', 'Pb'], ['Cadmium', 'Cd'], ['Lanthan', 'La'], ['Thallium', 'Tl'],
      ['Titan', 'Ti'], ['Wolfram', 'W'],
    ];
    for (const [label, symbol] of fromPdf) {
      expect(resolveElement(label, { lab: 'ati' })?.symbol, label).toBe(symbol);
    }
  });

  it('resolves a non-Latin label', () => {
    // ATI ships es/it/cn as copies of its English strings for most parameters, but a few
    // cn entries are genuinely Chinese. Normalisation must not destroy them.
    expect(resolveElement('镓')?.symbol).toBe('Ga');
  });

  it('tags every alias with its language, and lab-specific ones with the lab', () => {
    const kh = bySymbol('KH')!;
    const german = kh.aliases.find((alias) => alias.label === 'Karbonathärte');
    expect(german).toEqual({ label: 'Karbonathärte', lang: 'de', lab: 'ati' });

    const generic = kh.aliases.find((alias) => alias.label === 'alkalinity');
    expect(generic).toEqual({ label: 'alkalinity', lang: 'en' });
    expect(generic).not.toHaveProperty('lab');
  });

  it('leaves symbols unlabelled by language, since they do not have one', () => {
    const symbol = bySymbol('KH')!.aliases.find((alias) => alias.label === 'KH' && !alias.lab);
    expect(symbol).toEqual({ label: 'KH' });

    const atiSymbol = bySymbol('Al')!.aliases.find((alias) => alias.label === 'Al.');
    expect(atiSymbol).toEqual({ label: 'Al.', lab: 'ati' });
  });

  it('keeps ATI\'s per-language strings even when they repeat the English one', () => {
    // ATI serves "Carbonate hardness" as its Spanish label. A lookup has to succeed on
    // it, so the alias is kept with its own language rather than deduplicated away.
    const kh = bySymbol('KH')!;
    const langs = kh.aliases
      .filter((alias) => alias.lab === 'ati' && alias.label === 'Carbonate hardness')
      .map((alias) => alias.lang);
    expect(langs).toEqual(expect.arrayContaining(['en', 'es', 'it', 'cn']));
  });

  it('resolves bare symbols', () => {
    expect(resolveElement('Mg')?.symbol).toBe('Mg');
    expect(resolveElement('NO3')?.symbol).toBe('NO3');
    expect(resolveElement('PO4')?.symbol).toBe('PO4');
  });

  it("resolves ATI's trailing-dot symbols, which are in ATI's own data not just the PDF", () => {
    expect(resolveElement('Al.')?.symbol).toBe('Al');
    expect(resolveElement('La.')?.symbol).toBe('La');
    expect(resolveElement('Sal. total')?.symbol).toBe('Sal');
  });

  it('accepts the loose spellings a report may use', () => {
    expect(resolveElement('aluminum')?.symbol).toBe('Al');
    expect(resolveElement('sulphur')?.symbol).toBe('S');
    expect(resolveElement('  MAGNESIUM  ')?.symbol).toBe('Mg');
    expect(resolveElement('Molybdan')?.symbol).toBe('Mo'); // accents stripped
  });

  it('strips a method annotation, which is not part of the identity', () => {
    expect(normaliseLabel('Gesamtphosphor (ICP)')).toBe('gesamtphosphor');
    expect(resolveElement('Nitrat (IC)')?.symbol).toBe('NO3');
    expect(resolveElement('Phosphorus (P)')?.symbol).toBe('P');
  });

  it('returns null for an unknown label instead of guessing', () => {
    expect(resolveElement('Unobtainium')).toBeNull();
    expect(resolveElement('')).toBeNull();
    expect(resolveElement('   ')).toBeNull();
    expect(resolveElement('Leitfähigkeit')).toBeNull(); // real Oceamo parameter, no ATI equivalent
  });
});

describe('registry feeds the unit layer', () => {
  it('converts a value using the parameter it resolved', () => {
    const mg = resolveElement('Magnesium')!;
    expect(toMicrogramsPerLitre(1271, mg.displayUnit)).toEqual({ ok: true, valueUgL: 1_271_000 });

    const li = resolveElement('Lithium')!;
    expect(toMicrogramsPerLitre(182.1, li.displayUnit)).toEqual({ ok: true, valueUgL: 182.1 });
  });

  it('refuses to convert the physical parameters', () => {
    const kh = resolveElement('Karbonathärte')!;
    const result = toMicrogramsPerLitre(7.43, kh.displayUnit);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('not-convertible');
  });

  it('converts mmol/L using the registry molar mass', () => {
    const ca = resolveElement('Calcium')!;
    const result = toMicrogramsPerLitre(10, 'mmol/l', { molarMass: ca.molarMass });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.valueUgL).toBeCloseTo(400_780, 6);
  });
});

/**
 * The molar masses are the only hand-typed numbers in the whole registry, and the only
 * ones that feed a calculation — an error there produces a wrong value in silence rather
 * than a missing one. These checks anchor them against seawater concentrations that are
 * common knowledge in the hobby and in oceanography, so a typo in a mass shows up as a
 * concentration that is visibly not seawater.
 */
describe('molar masses are anchored to known seawater concentrations', () => {
  const mgPerLitre = (mmolPerLitre: number, symbol: string): number => {
    const element = bySymbol(symbol)!;
    const result = toMicrogramsPerLitre(mmolPerLitre, 'mmol/l', { molarMass: element.molarMass });
    if (!result.ok) throw new Error(`${symbol} did not convert: ${result.reason}`);
    return result.valueUgL / 1000;
  };

  const cases: Array<[symbol: string, mmolPerLitre: number, mgPerLitre: number, tolerance: number]> = [
    ['Ca', 10.28, 412, 3],
    ['Mg', 53.0, 1288, 5],
    ['K', 10.21, 399, 3],
    ['Na', 468.0, 10_760, 40],
    ['Sr', 0.0906, 7.94, 0.1],
    ['B', 0.416, 4.5, 0.1],
    ['Br', 0.842, 67.3, 0.5],
  ];

  it.each(cases)('%s at %s mmol/L is %s mg/L (±%s)', (symbol, mmol, expected, tolerance) => {
    const actual = mgPerLitre(mmol, symbol);
    expect(actual, symbol).toBeGreaterThan(expected - tolerance);
    expect(actual, symbol).toBeLessThan(expected + tolerance);
  });

  it('keeps every molar mass inside the range of real atomic weights', () => {
    for (const element of CANONICAL_ELEMENTS) {
      if (element.molarMass == null) continue;
      // Lightest entry is lithium at 6.94, heaviest is mercury at 200.592; the two
      // compounds sit at 62.0 and 94.97. Nothing may fall outside this envelope.
      expect(element.molarMass, element.symbol).toBeGreaterThan(6);
      expect(element.molarMass, element.symbol).toBeLessThan(250);
    }
  });
});

describe('detection limits', () => {
  it('returns ATI published limits in the parameter own unit', () => {
    expect(detectionLimit('Zn', 'ati')).toBe(0.25);
    expect(detectionLimit('Hg', 'ati')).toBe(0.07);
    expect(detectionLimit('Be', 'ati')).toBe(0.001);
  });

  it('follows the trailing-dot symbols back to ATI keys', () => {
    expect(detectionLimit('Al', 'ati')).toBe(0.07);
    expect(detectionLimit('La', 'ati')).toBe(0.01);
  });

  it('returns null where ATI publishes no limit, rather than a stand-in', () => {
    // ATI ships no lower_detection_limit_o for any element, and no limit at all for the
    // major elements.
    expect(detectionLimit('Zn', 'ati', 'rodi')).toBeNull();
    expect(detectionLimit('Ca', 'ati')).toBeNull();
    expect(detectionLimit('KH', 'ati')).toBeNull();
  });

  it('returns null for labs with no published limits', () => {
    expect(detectionLimit('Zn', 'oceamo')).toBeNull();
    expect(detectionLimit('Zn', 'triton')).toBeNull();
  });
});

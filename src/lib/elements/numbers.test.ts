import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { detectDecimalSeparator, parseDecimal } from './numbers';

const fixture = (path: string) => readFileSync(path, 'utf8');

describe('detectDecimalSeparator', () => {
  it('reads a point convention', () => {
    expect(detectDecimalSeparator('Magnesium 1271 mg/l Idealwert: 1257 mg/l\nKH 7.43 °dKH')).toBe('.');
  });

  it('reads a comma convention', () => {
    expect(detectDecimalSeparator('Calcium 71,8 mg/l\nBarium 37,91 µg/l')).toBe(',');
  });

  it('reports mixed when both conventions appear', () => {
    expect(detectDecimalSeparator('52 99% 51,7 - 53.0 - 54,5')).toBe('mixed');
  });

  it('reports unknown when there is no evidence', () => {
    expect(detectDecimalSeparator('Chlorid 19222 mg/l Natrium 10900 mg/l')).toBe('unknown');
  });

  it('ignores three-digit groups, which carry no information', () => {
    // `19,222` alone is 19222 or 19.222 depending on convention. Not evidence.
    expect(detectDecimalSeparator('Chlorid 19,222 mg/l')).toBe('unknown');
    expect(detectDecimalSeparator('Chlorid 19.222 mg/l')).toBe('unknown');
  });

  it('counts the decimal separator of a grouped number, not the grouping one', () => {
    expect(detectDecimalSeparator('18.928,55')).toBe(',');
    expect(detectDecimalSeparator('18,928.55')).toBe('.');
  });
});

describe('detectDecimalSeparator on real fixtures', () => {
  it('ATI 2024 card format uses a point despite being German', () => {
    const text = fixture('fixtures/real/ati/ati-nsw-charge-208.txt');
    expect(text).toContain('Salinität');
    expect(detectDecimalSeparator(text)).toBe('.');
  });

  it('ATI 2019 table format is mixed at document level: measurements use a point, dosing uses a comma', () => {
    const text = fixture('fixtures/real/ati/ati-absolute-ocean-charge-5.txt');
    // The recommendation block at the end prints `Dosierung 0,10 ml`, while every
    // measurement above prints `35.08 PSU`, `419.3 mg/l`. Whole-document detection is
    // therefore correctly undecided.
    expect(text).toMatch(/Dosierung 0,10 ml/);
    expect(detectDecimalSeparator(text)).toBe('mixed');

    // Scoped to the measurement region, the answer is unambiguous. This is what the ATI
    // parser will do: detect on the section it is about to read, not on the whole file.
    const measurements = text.slice(0, text.indexOf('Empfehlungen:'));
    expect(detectDecimalSeparator(measurements)).toBe('.');
  });

  it('every ATI fixture uses a point in its measurement region', () => {
    const files = [
      'ati-absolute-ocean-charge-2', 'ati-absolute-ocean-charge-3',
      'ati-absolute-ocean-charge-4', 'ati-absolute-ocean-charge-5',
      'ati-nsw-charge-145', 'ati-nsw-charge-146', 'ati-nsw-charge-182',
      'ati-nsw-charge-190', 'ati-nsw-charge-199', 'ati-nsw-charge-204',
      'ati-nsw-charge-208',
    ];
    for (const name of files) {
      const text = fixture(`fixtures/real/ati/${name}.txt`);
      const cut = text.search(/Empfehlungen:?\s/);
      const measurements = cut === -1 ? text : text.slice(0, cut);
      expect(detectDecimalSeparator(measurements), name).toBe('.');
    }
  });

  it('Oceamo German report uses a comma', () => {
    const text = fixture('fixtures/real/oceamo/oceamo-icpms-pielach-freshwater.txt');
    expect(detectDecimalSeparator(text)).toBe(',');
  });

  it('Fauna Marin mixes both in one document', () => {
    const text = fixture('fixtures/real/faunamarin/faunamarin-analysis-120-salt.txt');
    expect(detectDecimalSeparator(text)).toBe('mixed');
  });
});

describe('parseDecimal', () => {
  it('parses plain integers under any convention', () => {
    for (const sep of [',', '.', 'mixed', 'unknown'] as const) {
      expect(parseDecimal('1271', sep)).toEqual({ ok: true, value: 1271 });
    }
  });

  it('parses a point decimal under the point convention', () => {
    expect(parseDecimal('33.65', '.')).toEqual({ ok: true, value: 33.65 });
    expect(parseDecimal('0.001', '.')).toEqual({ ok: true, value: 0.001 });
  });

  it('parses a comma decimal under the comma convention', () => {
    expect(parseDecimal('71,8', ',')).toEqual({ ok: true, value: 71.8 });
    expect(parseDecimal('0,016', ',')).toEqual({ ok: true, value: 0.016 });
  });

  it('treats the other character as digit grouping', () => {
    expect(parseDecimal('19.222', ',')).toEqual({ ok: true, value: 19222 });
    expect(parseDecimal('19,222', '.')).toEqual({ ok: true, value: 19222 });
    expect(parseDecimal('18.928,55', ',')).toEqual({ ok: true, value: 18928.55 });
    expect(parseDecimal('18,928.55', '.')).toEqual({ ok: true, value: 18928.55 });
  });

  it('handles a sign', () => {
    expect(parseDecimal('-5.92', '.')).toEqual({ ok: true, value: -5.92 });
    expect(parseDecimal('+0.08', '.')).toEqual({ ok: true, value: 0.08 });
  });

  it('strips ordinary, non-breaking and narrow spaces used as grouping', () => {
    expect(parseDecimal('19 222', '.')).toEqual({ ok: true, value: 19222 });
    expect(parseDecimal('19 222', '.')).toEqual({ ok: true, value: 19222 });
    expect(parseDecimal('19 222,5', ',')).toEqual({ ok: true, value: 19222.5 });
  });

  it('refuses an ambiguous token when the document convention is unknown', () => {
    expect(parseDecimal('19,222', 'unknown')).toEqual({ ok: false, reason: 'ambiguous' });
    expect(parseDecimal('19.222', 'mixed')).toEqual({ ok: false, reason: 'ambiguous' });
  });

  it('still resolves unambiguous tokens in a mixed document', () => {
    expect(parseDecimal('51,7', 'mixed')).toEqual({ ok: true, value: 51.7 });
    expect(parseDecimal('53.0', 'mixed')).toEqual({ ok: true, value: 53 });
    expect(parseDecimal('54,5', 'mixed')).toEqual({ ok: true, value: 54.5 });
    expect(parseDecimal('18.928,55', 'mixed')).toEqual({ ok: true, value: 18928.55 });
  });

  it('reads repeated grouping separators as grouping', () => {
    expect(parseDecimal('1.234.567', 'mixed')).toEqual({ ok: true, value: 1234567 });
  });

  it('rejects anything that is not a bare number', () => {
    expect(parseDecimal('', '.')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDecimal('   ', '.')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDecimal('n.n', '.')).toEqual({ ok: false, reason: 'not-numeric' });
    expect(parseDecimal('---', '.')).toEqual({ ok: false, reason: 'not-numeric' });
    expect(parseDecimal('< 0.5', '.')).toEqual({ ok: false, reason: 'not-numeric' });
    expect(parseDecimal('7.43 °dKH', '.')).toEqual({ ok: false, reason: 'not-numeric' });
  });

  it('never returns 0 for a non-numeric token', () => {
    // Trap #2: below-detection markers must not silently become zero.
    for (const marker of ['n.n', 'n.n.', 'n.g.', '---', '--', 'n.d.', 'below detection limit']) {
      const result = parseDecimal(marker, '.');
      expect(result.ok).toBe(false);
    }
  });
});

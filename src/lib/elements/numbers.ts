/**
 * Decimal separator handling.
 *
 * Trap #3 in SPEC.md. Three labs, three conventions, and none of them follows the
 * language of the report:
 *
 *   ATI          measurements always use a point        "33.65 PSU"
 *                …but the dosing block of the 2019 format uses a comma, in the same
 *                file: "Mangan Empfohlen Dosierung 0,10 ml"
 *   Oceamo       follows the report language            "71,8" (de) / "0.067" (en)
 *   Fauna Marin  both, inside a single line             "51,7 - 53.0 - 54,5"
 *
 * So the separator is detected from the text, never assumed from the lab or the language,
 * and then passed explicitly to every value parsed from that text. Detection is a pure
 * function of whatever string it is given: a parser that knows its measurements live in
 * one section should detect on that section, not on the whole document.
 */

/** What the document uses. `mixed` means both conventions appear; `unknown` means no evidence either way. */
export type DecimalSeparator = ',' | '.' | 'mixed' | 'unknown';

export type DecimalParse =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'not-numeric' | 'ambiguous' };

/** Space characters used as digit-group separators in European typography. */
const SPACES = /[\s   ]/g;

/** A run of digits with at least one `,` or `.` inside it. */
const SEPARATED_NUMBER = /\d+(?:[.,]\d+)+/g;

/**
 * `23.07.2022`, `12.06.2025`, `2.0.34` — three short groups joined by the same character.
 * Every lab report is full of these and none of them says anything about the numeric
 * convention. Without this exclusion an Oceamo report, whose measurements use commas,
 * looks "mixed" purely because its header carries a dotted date.
 */
const DATE_LIKE = /^\d{1,4}([.,])\d{1,2}\1\d{2,4}$/;

/**
 * Decide the decimal separator of a whole document.
 *
 * A separator followed by exactly three digits, at the end of the token, carries no
 * information: `19,222` is 19222 under one convention and 19.222 under the other. Those
 * occurrences are not counted as evidence either way.
 */
export function detectDecimalSeparator(text: string): DecimalSeparator {
  let commaVotes = 0;
  let dotVotes = 0;

  for (const [token] of text.matchAll(SEPARATED_NUMBER)) {
    if (DATE_LIKE.test(token)) continue;
    const parts = token.split(/[.,]/);
    const separators = [...token].filter((c) => c === ',' || c === '.');

    for (let i = 0; i < separators.length; i++) {
      const digitsAfter = parts[i + 1].length;
      const isLast = i === separators.length - 1;

      // Not the last separator: it groups thousands, whatever it is.
      if (!isLast) continue;
      // Last separator with exactly three digits after it: undecidable, no vote.
      if (digitsAfter === 3) continue;

      if (separators[i] === ',') commaVotes++;
      else dotVotes++;
    }
  }

  if (commaVotes > 0 && dotVotes > 0) return 'mixed';
  if (commaVotes > 0) return ',';
  if (dotVotes > 0) return '.';
  return 'unknown';
}

/**
 * Parse one numeric token using a separator already decided for the document.
 *
 * With `mixed` or `unknown`, only tokens that are unambiguous on their own are accepted:
 * a token carrying a single separator followed by exactly three digits is refused rather
 * than guessed. On this product a missing value is recoverable, a wrong one is not.
 */
export function parseDecimal(raw: string, separator: DecimalSeparator): DecimalParse {
  const token = raw.replace(SPACES, '');
  if (token === '') return { ok: false, reason: 'empty' };
  if (!/^[+-]?\d+(?:[.,]\d+)*$/.test(token)) return { ok: false, reason: 'not-numeric' };

  const sign = token.startsWith('-') ? -1 : 1;
  const digits = token.replace(/^[+-]/, '');
  const separators = [...digits].filter((c) => c === ',' || c === '.');

  let decimalChar: ',' | '.' | null;

  if (separators.length === 0) {
    decimalChar = null;
  } else if (separator === ',' || separator === '.') {
    // The document's decimal character may simply not occur in this token, in which case
    // every separator present is grouping: `19.222` under a comma convention is 19222.
    decimalChar = digits.includes(separator) ? separator : null;
  } else if (new Set(separators).size === 2) {
    // Both characters present: the last one is the decimal point, the other groups.
    decimalChar = separators[separators.length - 1] as ',' | '.';
  } else {
    const only = separators[0] as ',' | '.';
    const parts = digits.split(only);
    // `1.234` / `1,234` on its own could be either. Refuse it.
    if (separators.length === 1 && parts[1].length === 3) return { ok: false, reason: 'ambiguous' };
    // Repeated single separator (`1.234.567`) can only be grouping.
    decimalChar = separators.length > 1 ? null : only;
  }

  let normalised: string;
  if (decimalChar === null) {
    normalised = digits.replace(/[.,]/g, '');
  } else {
    const grouping = decimalChar === ',' ? '.' : ',';
    const lastIndex = digits.lastIndexOf(decimalChar);
    normalised =
      digits.slice(0, lastIndex).replace(/[.,]/g, '') +
      '.' +
      digits.slice(lastIndex + 1).replace(new RegExp(`\\${grouping}`, 'g'), '');
  }

  const value = Number(normalised);
  if (!Number.isFinite(value)) return { ok: false, reason: 'not-numeric' };
  return { ok: true, value: sign * value };
}

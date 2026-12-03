/**
 * Unit recognition and conversion to the canonical internal unit, µg/L.
 *
 * Trap #1 in SPEC.md. Two rules drive every decision here:
 *
 *   - a value is never returned without a unit;
 *   - when a conversion cannot be made safely, the layer refuses and says why, rather
 *     than producing a plausible number. On this product a wrong value is worse than a
 *     missing one.
 */

/** Every unit the layer recognises. */
export type UnitId =
  | 'ug/L'
  | 'mg/L'
  | 'g/L'
  | 'ppb'
  | 'ppm'
  | 'ppt'
  | 'mmol/L'
  | 'dKH'
  | 'PSU';

export type UnitKind =
  /** Convertible to µg/L by a fixed factor. */
  | 'mass-concentration'
  /** Convertible to µg/L, but only with the element's molar mass. */
  | 'molar-concentration'
  /** A real measurement that is not an element concentration and must not be converted. */
  | 'non-convertible'
  /** Recognised, but its meaning is not determined by the symbol alone. */
  | 'ambiguous';

export interface UnitInfo {
  id: UnitId;
  /** How the unit is printed back to the user. */
  display: string;
  kind: UnitKind;
  /** Multiplier to µg/L. Only present for `mass-concentration`. */
  factorToUgL?: number;
  /** Why this unit is not convertible, shown in warnings. */
  note?: string;
}

const UNITS: Record<UnitId, UnitInfo> = {
  'ug/L': { id: 'ug/L', display: 'µg/L', kind: 'mass-concentration', factorToUgL: 1 },
  'mg/L': { id: 'mg/L', display: 'mg/L', kind: 'mass-concentration', factorToUgL: 1_000 },
  'g/L': { id: 'g/L', display: 'g/L', kind: 'mass-concentration', factorToUgL: 1_000_000 },

  // ppm/ppb are mass ratios (mg/kg, µg/kg). Converting them to a volume concentration
  // assumes 1 L of sample weighs 1 kg. Seawater at 35 PSU is ~1.025 kg/L, so this
  // understates by ~2.5%. Aquarium labs use the two interchangeably and the error is well
  // inside their own reproducibility, so the assumption is taken — and written down here
  // rather than hidden in a constant.
  ppb: { id: 'ppb', display: 'ppb', kind: 'mass-concentration', factorToUgL: 1 },
  ppm: { id: 'ppm', display: 'ppm', kind: 'mass-concentration', factorToUgL: 1_000 },

  // "ppt" is parts per thousand in salinity contexts and parts per trillion in trace
  // metal contexts — a factor of 10^9 apart. Nothing in the token says which. It is
  // recognised so the value is never silently dropped, and refused so it is never
  // silently wrong. The caller disambiguates explicitly.
  ppt: {
    id: 'ppt',
    display: 'ppt',
    kind: 'ambiguous',
    note: 'ppt means parts per thousand or parts per trillion depending on context',
  },

  'mmol/L': { id: 'mmol/L', display: 'mmol/L', kind: 'molar-concentration' },

  dKH: {
    id: 'dKH',
    display: '°dKH',
    kind: 'non-convertible',
    note: 'carbonate hardness, measured by titration — not an element concentration',
  },
  PSU: {
    id: 'PSU',
    display: 'PSU',
    kind: 'non-convertible',
    note: 'salinity, measured by probe or calculated — context for the other values, not one of them',
  },
};

/**
 * Written forms seen in real reports, normalised.
 *
 * The micro sign arrives as at least three different characters: U+00B5 MICRO SIGN,
 * U+03BC GREEK SMALL LETTER MU, and a plain `u` when the PDF font has no glyph for
 * either. All three appear in the fixtures.
 */
const ALIASES: Record<string, UnitId> = {
  'ug/l': 'ug/L',
  'ugl': 'ug/L',
  'mcg/l': 'ug/L',
  'ug/liter': 'ug/L',
  'ug/litre': 'ug/L',

  'mg/l': 'mg/L',
  'mgl': 'mg/L',
  'mg/liter': 'mg/L',
  'mg/litre': 'mg/L',

  'g/l': 'g/L',

  'ppb': 'ppb',
  'partsperbillion': 'ppb',
  'ppm': 'ppm',
  'partspermillion': 'ppm',
  'ppt': 'ppt',
  'partsperthousand': 'ppt',
  'partspertrillion': 'ppt',

  'mmol/l': 'mmol/L',
  'mmoll': 'mmol/L',

  'dkh': 'dKH',
  'kh': 'dKH',
  'dh': 'dKH',

  'psu': 'PSU',
};

/**
 * Fold a raw unit string to its lookup key: lower case, micro variants folded to `u`,
 * degree signs and spaces removed.
 */
function normaliseUnitToken(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[µμ]/g, 'u')
    .replace(/[°\s   ]/g, '')
    .toLowerCase();
}

/** Recognise a unit as written in a report. Returns `null` for anything unknown. */
export function parseUnit(raw: string): UnitInfo | null {
  const key = normaliseUnitToken(raw);
  if (key === '') return null;
  const id = ALIASES[key];
  return id ? UNITS[id] : null;
}

/** Look a unit up by its canonical id. */
export function unitById(id: UnitId): UnitInfo {
  return UNITS[id];
}

export type ConversionFailure =
  | 'unknown-unit'
  | 'not-convertible'
  | 'ambiguous-unit'
  | 'missing-molar-mass'
  | 'not-a-number';

export type ConversionResult =
  | { ok: true; valueUgL: number }
  | { ok: false; reason: ConversionFailure; unit?: UnitInfo };

export interface ConversionOptions {
  /** g/mol, required for `mmol/L`. */
  molarMass?: number;
  /**
   * Resolve `ppt` explicitly. Nothing else may set this — if a report ever states which
   * meaning it uses, the parser passes it here and the decision is recorded at the call
   * site instead of guessed here.
   */
  pptMeaning?: 'thousand' | 'trillion';
}

/** Convert a measured value to µg/L, or explain why it cannot be done. */
export function toMicrogramsPerLitre(
  value: number,
  unit: UnitInfo | string,
  options: ConversionOptions = {}
): ConversionResult {
  if (!Number.isFinite(value)) return { ok: false, reason: 'not-a-number' };

  const info = typeof unit === 'string' ? parseUnit(unit) : unit;
  if (!info) return { ok: false, reason: 'unknown-unit' };

  switch (info.kind) {
    case 'mass-concentration':
      return { ok: true, valueUgL: value * info.factorToUgL! };

    case 'molar-concentration': {
      if (options.molarMass == null || !Number.isFinite(options.molarMass)) {
        return { ok: false, reason: 'missing-molar-mass', unit: info };
      }
      // mmol/L → mol/L (÷1000) → g/L (×M) → µg/L (×1e6)
      return { ok: true, valueUgL: value * options.molarMass * 1_000 };
    }

    case 'ambiguous': {
      if (info.id === 'ppt' && options.pptMeaning) {
        const factor = options.pptMeaning === 'thousand' ? 1_000_000 : 0.001;
        return { ok: true, valueUgL: value * factor };
      }
      return { ok: false, reason: 'ambiguous-unit', unit: info };
    }

    case 'non-convertible':
      return { ok: false, reason: 'not-convertible', unit: info };
  }
}

/** Human-readable reason, for `parseWarnings`. */
export function describeFailure(result: Extract<ConversionResult, { ok: false }>): string {
  switch (result.reason) {
    case 'unknown-unit':
      return 'unit not recognised';
    case 'not-convertible':
      return result.unit?.note ?? 'unit is not an element concentration';
    case 'ambiguous-unit':
      return result.unit?.note ?? 'unit is ambiguous';
    case 'missing-molar-mass':
      return 'molar mass required to convert mmol/L';
    case 'not-a-number':
      return 'value is not a finite number';
  }
}

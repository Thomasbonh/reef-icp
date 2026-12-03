/**
 * Turns a parsed report into the rows the page draws.
 *
 * The one idea the product has to carry: how far each element sits from natural seawater.
 * A row only earns a place on that scale if there is something real to compare — a
 * measured number, a convertible unit, and a sourced seawater value. Everything else is
 * still shown, with its value and the reason it is off the scale.
 */

import { bySymbol } from '@/lib/elements/canonical';
import { familyOf, type MeasurementFamily } from '@/lib/elements/measurement-family';
import { deviationWeight, dispersionFor } from '@/lib/elements/dispersion.mjs';
import { nswValue, salinityWarning } from '@/lib/elements/reference';
import labRanges from '@/lib/data/lab-ranges.json';
import type { IcpReport, MeasurementStatus } from '@/lib/parsers/types';
import type { Dispersion, LabId } from '@/lib/types';

/** The only loaded precision series is Oceamo's and must never be transferred to ATI. */
const DISPERSION_SOURCE_LAB: LabId = 'oceamo';

export type OffScaleReason =
  | 'not-measured'
  | 'below-detection'
  | 'no-seawater-reference'
  | 'not-a-concentration';

export type View = 'as-measured' | 'normalized';

/**
 * Elements that follow salinity, and may therefore be rescaled to 35 PSU.
 *
 * These ten are exactly the solutes of the Reference Composition. Seawater holds them in
 * fixed proportions — the Principle of Constant Proportions — so when a tank sits at
 * 33.6 PSU instead of 35, every one of them reads about 4% low together. Dividing by the
 * measured salinity removes that shared offset and leaves what is actually specific to
 * each element.
 *
 * Everything else is excluded, on purpose:
 *
 *   - nutrients (NO3, PO4, P) are consumed and produced by the tank; their concentration
 *     has no fixed relation to salinity;
 *   - pollutants and trace metals enter from salt mix, food, equipment and top-off water,
 *     not from the salinity of the water;
 *   - KH is titrated alkalinity, not a solute concentration, and is dosed independently;
 *   - salinity itself is the divisor.
 *
 * Li, Rb and Mo behave conservatively in the open ocean and could arguably join this
 * list. They are left out: none of them has a sourced natural-seawater value here, so
 * normalising them would change a number nothing is compared against. When in doubt, do
 * not normalise.
 */
export const CONSERVATIVE_ELEMENTS: readonly string[] = [
  'Cl', 'Na', 'Mg', 'S', 'Ca', 'K', 'Br', 'Sr', 'B', 'F',
];

/** The salinity the natural-seawater reference is defined at. */
export const REFERENCE_SALINITY_PSU = 35;

export interface Row {
  /** The laboratory that produced this reading. */
  lab: LabId;
  symbol: string;
  /** English name, for the label column. */
  name: string;
  group: string;
  status: MeasurementStatus;
  /** Exactly what the report printed. */
  rawValue: string;
  /** The value in this parameter's conventional unit, `null` unless measured. */
  displayValue: number | null;
  /** Always present. A value is never shown without one. */
  displayUnit: string;
  /** The same value rescaled to 35 PSU. `null` unless this element is conservative. */
  normalizedValue: number | null;
  /** Whether this element follows salinity and may be rescaled. */
  conservative: boolean;
  /**
   * Which instrument produced it — `unknown` unless a laboratory documents it.
   *
   * The deviation axis does not care: a ratio to seawater is a ratio whatever measured it.
   * Anything on screen that talks about *uncertainty* does care, because a dispersion
   * figure belongs to a method.
   */
  measurementFamily: MeasurementFamily;
  /** Natural seawater in the same unit, `null` when unsourced. */
  referenceValue: number | null;
  /** measured divided by natural seawater. `null` when the row is off the scale. */
  ratio: number | null;
  /** The same after rescaling to 35 PSU. `null` when the row cannot be normalised. */
  normalizedRatio: number | null;
  /** Why this row has no place on the deviation scale. `null` when it does. */
  offScale: OffScaleReason | null;
}

export interface Normalization {
  /** True when a salinity was reported and at least one element can be rescaled. */
  available: boolean;
  salinityPsu: number | null;
  /** 35 / measured salinity. `null` when unavailable. */
  factor: number | null;
  /** Why normalisation is unavailable, when it is. */
  reason: string | null;
}

export interface Analysis {
  lab: LabId;
  rows: Row[];
  /** Normalised whenever a salinity is reported, raw otherwise. */
  defaultView: View;
  normalization: Normalization;
  onScale: number;
  warnings: string[];
}

/** The value to show for a row under a given view. */
export function valueFor(row: Row, view: View): number | null {
  if (view === 'normalized' && row.conservative) return row.normalizedValue;
  return row.displayValue;
}

/** The ratio to plot for a row under a given view. */
export function ratioFor(row: Row, view: View): number | null {
  if (view === 'normalized' && row.conservative) return row.normalizedRatio;
  return row.ratio;
}

/**
 * The published dispersion applicable to the value **currently on screen**.
 *
 * Resolved from the value under the active view, not from the raw reading. A rescaled
 * value sits at a different concentration, and the dispersion is a function of
 * concentration — so anything else would pair a numerator from one view with a
 * denominator from another. That mismatch existed here and produced a weight that stayed
 * put while the axis beside it moved.
 */
export function dispersionForView(row: Row, view: View): Dispersion {
  if (row.lab !== DISPERSION_SOURCE_LAB) {
    return {
      percent: null,
      status: 'no-data',
      basis: `no ${row.lab.toUpperCase()}-specific dispersion is loaded for this reading`,
      method: null,
      isBound: false,
      caveat:
        'The published Oceamo series is an external benchmark and is not transferred across laboratories.',
    };
  }
  return dispersionFor(
    labRanges.precisionData.entries,
    row.symbol,
    valueFor(row, view),
    row.displayUnit
  ) as Dispersion;
}

/**
 * The distance from natural seawater, in multiples of the dispersion — under one view.
 *
 * A ratio and not a verdict: 1.1x and 94x are different claims. **It is meaningless
 * without naming the view that produced it** — on a conservative element the two views can
 * disagree by more than a factor of two, in either direction. See SPEC.md, the Mg/S trap.
 */
export function weightForView(row: Row, view: View): number | null {
  return deviationWeight(ratioFor(row, view), dispersionForView(row, view).percent);
}

/**
 * How much of a normalised gap is the salinity correction rather than the element.
 *
 * The correction multiplies every conservative element by the same factor, so it moves
 * each of them by the same proportion regardless of what the element is doing. When that
 * shift is most of the gap, the gap is mostly a unit conversion — and a reader who cannot
 * see that will quote it as an elemental imbalance.
 *
 * `points` is in percentage points of the gap; `share` is its fraction of the gap.
 * Returns null where the question does not arise: raw view, non-conservative element, or
 * no ratio at all.
 */
export function salinityContribution(
  row: Row,
  analysis: Analysis,
  view: View
): {
  gapRawPercent: number;
  gapNormalizedPercent: number;
  shiftPoints: number;
  widened: boolean;
  /** Only defined when the correction widened the gap without carrying it across seawater. */
  share: number | null;
} | null {
  if (view !== 'normalized' || !row.conservative) return null;
  const raw = row.ratio;
  const normalized = row.normalizedRatio;
  if (raw == null || normalized == null) return null;

  const gapRawPercent = Math.abs(raw - 1) * 100;
  const gapNormalizedPercent = Math.abs(normalized - 1) * 100;
  const shiftPoints = Math.abs(normalized - raw) * 100;
  const widened = gapNormalizedPercent > gapRawPercent;

  // A "share of the gap" only means anything when the correction pushed the value further
  // from seawater and did not carry it across. Where it pulled the value towards seawater
  // — Ca, K, Na and S on this fixture — the correction *shrank* the gap, and dividing the
  // shift by the remainder gives 444%, which is not a share of anything. Both gaps are
  // always reported; the ratio is offered only where it is defined.
  const share =
    widened && gapNormalizedPercent > 0 && shiftPoints <= gapNormalizedPercent
      ? shiftPoints / gapNormalizedPercent
      : null;

  return { gapRawPercent, gapNormalizedPercent, shiftPoints, widened, share };
}

/**
 * What the weight becomes if the reported salinity is wrong by ±`deltaPsu`.
 *
 * Sensitivity, **not** a confidence interval. No laboratory publishes an uncertainty for
 * salinity, so there is no interval to state; this only answers "how much would it move
 * if it were off by this much", with the amount chosen by the reader rather than derived.
 */
export function weightUnderSalinityError(
  row: Row,
  analysis: Analysis,
  deltaPsu: number
): { low: number; high: number } | null {
  if (row.lab !== DISPERSION_SOURCE_LAB) return null;
  const salinity = analysis.normalization.salinityPsu;
  if (!row.conservative || salinity == null || row.ratio == null || row.displayValue == null) return null;

  const weights: number[] = [];
  for (const psu of [salinity - deltaPsu, salinity + deltaPsu]) {
    if (psu <= 0) continue;
    const factor = REFERENCE_SALINITY_PSU / psu;
    const value = row.displayValue * factor;
    const ratio = row.ratio * factor;
    const dispersion = dispersionFor(
      labRanges.precisionData.entries,
      row.symbol,
      value,
      row.displayUnit
    ) as Dispersion;
    const weight = deviationWeight(ratio, dispersion.percent);
    if (weight != null) weights.push(weight);
  }
  if (weights.length === 0) return null;
  return { low: Math.min(...weights), high: Math.max(...weights) };
}

const MICROGRAMS_PER_LITRE = 'µg/L';
const MILLIGRAMS_PER_LITRE = 'mg/L';

/** English display names, keyed by canonical symbol. */
function displayName(symbol: string): string {
  const element = bySymbol(symbol);
  const english = element?.aliases.find((alias) => alias.lang === 'en' && alias.lab === 'ati');
  return english?.label ?? symbol;
}

function groupOf(symbol: string): string {
  const element = bySymbol(symbol);
  if (!element) return 'Other';
  if (element.kind === 'physical') return 'Base';
  if (element.kind === 'compound') return 'Nutrients';
  return element.displayUnit.id === 'mg/L' ? 'Major elements' : 'Trace elements';
}

export function offScaleReasonText(reason: OffScaleReason): string {
  switch (reason) {
    case 'not-measured':
      return 'not measured';
    case 'below-detection':
      return 'below the detection limit';
    case 'no-seawater-reference':
      return 'no sourced seawater value';
    case 'not-a-concentration':
      return 'not an element concentration';
  }
}

export function analyse(report: IcpReport): Analysis {
  const rows: Row[] = [];

  const salinityPsu = report.salinityPsu;
  const factor =
    salinityPsu != null && salinityPsu > 0 ? REFERENCE_SALINITY_PSU / salinityPsu : null;

  for (const measurement of report.measurements) {
    const element = bySymbol(measurement.element);
    const displayUnit = element?.displayUnit.display ?? measurement.rawUnit;
    const reference = nswValue(measurement.element);

    // The reference is per litre in mg; a trace element is shown in micrograms.
    const referenceValue =
      reference == null
        ? null
        : displayUnit === MICROGRAMS_PER_LITRE
          ? reference.valueMgPerLitre * 1000
          : reference.valueMgPerLitre;

    let displayValue: number | null = null;
    if (measurement.status === 'measured' && measurement.valueUgL != null) {
      displayValue = displayUnit === MILLIGRAMS_PER_LITRE ? measurement.valueUgL / 1000 : measurement.valueUgL;
    } else if (measurement.status === 'measured') {
      // A measured value in a unit that does not convert: dKH, PSU. Show it as printed.
      const numeric = Number(measurement.rawValue.replace(',', '.'));
      displayValue = Number.isFinite(numeric) ? numeric : null;
    }

    let offScale: OffScaleReason | null = null;
    if (measurement.status === 'not_measured') offScale = 'not-measured';
    else if (measurement.status === 'below_detection') offScale = 'below-detection';
    else if (element && !element.convertible) offScale = 'not-a-concentration';
    else if (referenceValue == null) offScale = 'no-seawater-reference';

    const ratio =
      offScale === null && displayValue != null && referenceValue != null && referenceValue > 0
        ? displayValue / referenceValue
        : null;

    const conservative = CONSERVATIVE_ELEMENTS.includes(measurement.element) && factor != null;
    const normalizedValue = conservative && displayValue != null ? displayValue * factor! : null;
    const normalizedRatio = conservative && ratio != null ? ratio * factor! : null;

    // The dispersion is NOT resolved here. It depends on the concentration on screen, and
    // that changes with the view — see `dispersionForView`. Freezing it at analysis time
    // is what let the weight and the axis drift apart.
    rows.push({
      lab: report.lab,
      symbol: measurement.element,
      name: displayName(measurement.element),
      group: groupOf(measurement.element),
      status: measurement.status,
      rawValue: measurement.rawValue,
      displayValue,
      displayUnit,
      normalizedValue,
      conservative,
      // The loaded method attribution is Oceamo-specific. ATI rows stay unknown until ATI
      // documents which method produced each parameter.
      measurementFamily:
        report.lab === DISPERSION_SOURCE_LAB ? familyOf(measurement.element) : 'unknown',
      referenceValue,
      ratio,
      normalizedRatio,
      offScale: ratio == null ? (offScale ?? 'no-seawater-reference') : null,
    });
  }

  const warnings = [...report.parseWarnings];
  if (report.lab !== DISPERSION_SOURCE_LAB) {
    warnings.push(
      `No ${report.lab.toUpperCase()}-specific measurement dispersion is loaded. Numeric gaps from natural seawater are shown, but no claim is made about whether that laboratory can resolve them.`
    );
  }
  const salinity = salinityWarning(report.salinityPsu);
  if (salinity) warnings.push(salinity);

  const normalizable = rows.some((row) => row.conservative);
  const normalization: Normalization = {
    available: normalizable,
    salinityPsu,
    factor,
    reason:
      factor == null
        ? 'this report does not state a salinity, so values cannot be rescaled to 35 PSU'
        : normalizable
          ? null
          : 'this report contains none of the elements that follow salinity',
  };

  return {
    lab: report.lab,
    rows,
    defaultView: normalization.available ? 'normalized' : 'as-measured',
    normalization,
    onScale: rows.filter((row) => row.ratio != null).length,
    warnings,
  };
}

/**
 * Where a ratio sits on the scale, as a fraction from 0 to 1 with natural seawater at
 * 0.5.
 *
 * Logarithmic, because an element at half of seawater and one at twice it are the same
 * size of problem in opposite directions. The axis runs from half to double, and not
 * wider: real aquarium deviations on the major elements are a few percent, and on a
 * decade-wide axis they collapse into the centre line and say nothing. Ratios outside
 * the range are pinned to the end and reported as pinned, never silently flattened.
 */
export const SCALE_MIN_RATIO = 0.5;
export const SCALE_MAX_RATIO = 2;

const HALF_SPAN = Math.log2(SCALE_MAX_RATIO);

export function scalePosition(ratio: number): number {
  const position = (Math.log2(ratio) / HALF_SPAN + 1) / 2;
  return Math.min(1, Math.max(0, position));
}

/** True when the value is off the end of the axis and the marker had to be pinned. */
export function isPinned(ratio: number): boolean {
  return ratio < SCALE_MIN_RATIO || ratio > SCALE_MAX_RATIO;
}
